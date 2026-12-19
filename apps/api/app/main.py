import asyncio
import contextlib
import logging
import threading
import urllib.request
from collections import Counter, defaultdict, deque

from starlette.applications import Starlette
from starlette.concurrency import run_in_threadpool
from starlette.responses import JSONResponse, StreamingResponse
from starlette.routing import Route, WebSocketRoute

from . import doll_bridge, doll_guest, media, profile, push, stt
from .accounts import (
    HTTPException,
    auth,
    check,
    identity,
    json,
    membership,
    now,
    os,
    pair,
    uid,
)
from .db import db, one, rows, run, session, url
from .guard import assistant
from .responses import error, relationship
from .shared import deliver, shared, visible
from .validation import validate_request

lock=threading.RLock()
events=defaultdict(lambda:deque(maxlen=128))
user_events=defaultdict(lambda:deque(maxlen=128))
# Unauthenticated bench-debug channel (DOLL_GUEST_DEBUG only). Mirrors the
# owner's device events so a guest can watch conflict detection / breathing
# echoes without having an account.
guest_events=deque(maxlen=128)
presence=Counter()
online=Counter()
prefix='/api/v1/'

def emit(c,name,data):
    ring=events[c,name.startswith('room.')]
    ring.append(dict(seq=ring[-1]['seq']+1 if ring else 1,type=name,data=data))

def emit_user(user_id,name,data):
    # Owner-only channel (e.g. device.tentative_alert / device.state). Never
    # written to the couple channel: the partner must not receive it.
    ring=user_events[user_id]
    ring.append(dict(seq=ring[-1]['seq']+1 if ring else 1,type=name,data=data))

def emit_guest(name,data):
    if not doll_guest.guest_debug_enabled():
        return
    guest_events.append(dict(
        seq=guest_events[-1]['seq']+1 if guest_events else 1,
        type=name,data=data))

def handle_device_event(pair_id,slot,event):
    with session(True):
        try:
            binding=one('select * from doll_bindings where couple_id=? and slot=?',pair_id,slot)
            if not binding:
                logging.warning('[doll-mqtt] event for unbound device %s/%s',pair_id,slot)
                return
            if one('select 1 from device_tentative_alerts where event_id=?',event['eventId']):
                return
            alert_id=uid()
            t=now()
            run('''insert into device_tentative_alerts(id,couple_id,user_id,device_id,slot,event_id,occurred_at,duration_ms,confidence,created_at)
                values(?,?,?,?,?,?,?,?,?,?)''',alert_id,pair_id,binding['user_id'],binding['device_id'],slot,event['eventId'],event['timestamp'],event['durationMs'],float(event['confidence']),t)
            db.commit()
            with lock:
                alert_data=dict(
                    id=alert_id,event_id=event['eventId'],slot=slot,
                    duration_ms=event['durationMs'],confidence=float(event['confidence']),
                    occurred_at=event['timestamp'],created_at=t)
                emit_user(binding['user_id'],'device.tentative_alert',alert_data)
                emit_guest('device.tentative_alert',alert_data)
        except Exception:
            db.rollback()
            logging.exception('[doll-mqtt] failed to persist device event')

def handle_device_state(pair_id,slot,state):
    with session(True):
        try:
            binding=one('select * from doll_bindings where couple_id=? and slot=?',pair_id,slot)
            if not binding:
                return
            online=1 if state['status']=='online' else 0
            breathing=int(bool(state['breathing']))
            t=now()
            run('update doll_bindings set online=?,breathing=?,last_seen_at=? where couple_id=? and slot=?',online,breathing,t,pair_id,slot)
            db.commit()
            with lock:
                state_data=dict(
                    slot=slot,status=state['status'],breathing=bool(breathing),updated_at=t)
                emit_user(binding['user_id'],'device.state',state_data)
                emit_guest('device.state',state_data)
        except Exception:
            db.rollback()
            logging.exception('[doll-mqtt] failed to persist device state')

bridge=doll_bridge.build_bridge(
    doll_bridge.bridge_settings_from_env(),
    on_event=handle_device_event,
    on_state=handle_device_state,
)
doll_bridge.set_default_bridge(bridge)

def health():
    # spec §401 契约：database/object_storage 返回 ready/unavailable；
    # Redis 已移除（单实例进程内状态），验收口径待 Williams 确认。
    result={'database':'unavailable','object_storage':'unavailable'}
    try:
        with session():
            if url and one("select 1 as ok from pg_extension where extname='vector' and to_regclass('users') is not null"):
                result['database']='ready'
            db.commit()
    except Exception: pass
    try:
        with urllib.request.urlopen(os.getenv('S3_ENDPOINT','http://127.0.0.1:9000')+'/minio/health/ready',timeout=1) as r:
            if r.status==200: result['object_storage']='ready'
    except OSError: pass
    return JSONResponse(result,200 if all(v=='ready' for v in result.values()) else 503)

def dispatch(req,path,d,pending,callbacks):
    if path.startswith('auth/') and d is not None:
        return auth(path[5:],d,req.client.host,callbacks)
    if path.startswith('doll/guest/'):
        return doll_guest.guest_doll(path[len('doll/guest/'):],d)
    u=identity(req.headers)
    m=membership(u)
    if path=='me':
        return dict(user=profile.profile(u,d),relationship=relationship(m))
    if path=='me/export' and d is None: return profile.export(u,req.query_params)
    if path=='me/delete' and d is not None: return profile.close_account(u,m,d)
    if path=='me/password' and d is not None: return profile.change_password(u,d)
    if path=='me/preferences' or path.startswith('me/preferences/'):
        return profile.preferences(u,path,d)
    if path=='media/transcribe' and d is not None: return stt.transcribe(u,d)
    if path=='push/devices' and d is not None: return push.register(u,d)
    if path=='push/devices/unregister' and d is not None: return push.unregister(u,d)
    if path=='relationship-evaluations' and d is None:
        return profile.relationship_evaluations(m)
    if path=='media/presign' and d and d.get('download_avatar') is True:
        return media.avatar_download(u,m,d)
    if path=='media/presign' and d and d.get('avatar') is True:
        check(d.get('kind')=='image' and 'message_id' not in d and 'wall_slot_index' not in d and 'status_card_id' not in d)
        return media.presign('avatar-'+u,u,d)
    if path.startswith('couples/') and d is not None:
        result=pair(path[8:],u,d)
        if path in ('couples/invite','couples/invite/active'): return result
        current=membership(u)
        return relationship(current)
    key=req.headers.get('idempotency-key')
    if path=='mamai/messages' and d is None:
        return rows('select role,content,metadata_json,created_at from assistant_messages where user_id=? order by created_at desc limit 100',u)
    if path in ('mamai/messages','mamai/messages/stream','mamai/bilateral-relay') and d is not None:
        relay=path.endswith('relay')
        if relay: check(m and not m['unlinked_at'],403)
        return assistant(u,d,key or d.get('client_request_id'),relay,req.headers)
    c=check(m,403)['id']
    if path=='media/presign' and d is not None and ('message_id' in d or 'wall_slot_index' in d or 'status_card_id' in d): return media.presign(c,u,d)
    if d is None:
        check(
            path in ('messages','capsules/pending','room','common-memories','status-cards','review','reviews','bilateral/invitations','doll/device','doll/conflict-alerts')
            or (path.startswith('reviews/') and path.count('/')==1),
            405,
        )
    else:
        check(not m['unlinked_at'],423)
    if path=='media/presign': return media.presign(c,u,d)
    obj=upload_key(path,d)
    if obj is not None: media.confirm(c,u,obj)
    return shared(path,u,c,d,key,lambda *args:pending.append(args),req.query_params)


def upload_key(path,d):
    if not d: return None
    if path=="me": return d.get("avatar_key")
    if path=='messages' and d.get('message_type') in ('image','voice','video','file'):
        return d['content']
    if path=='messages' and d.get('message_type')=='capsule':
        return d.get('audio_object_key')
    if path=='status-cards' and d.get('remove') is not True:
        return d.get('photo_object_key')
    if path=='room/prints' and d.get('remove') is not True:
        return d['photo_object_key']
    return None

def transaction(req,path,d):
    pending=[]
    callbacks=[]
    obj=upload_key(path,d)
    if obj is not None: media.verify(req.headers,obj)
    with session(d is not None):
        try:
            result=dispatch(req,path,d,pending,callbacks)
            db.commit()
        except HTTPException:
            # Persist failed challenge counters and refresh-family revocations.
            if path.startswith('auth/') or path in ('couples/join','me/delete','me/password'): db.commit()
            else: db.rollback()
            raise
        except Exception:
            db.rollback()
            raise
        with lock:
            for event in pending: emit(*event)
    push.dispatch_async(pending,lambda c,u: online[c,u]>0)
    for callback in callbacks:
        try: callback()
        except OSError: raise HTTPException(503,'Email unavailable') from None
    return result() if callable(result) else result

async def endpoint(req):
    path=req.path_params['path']
    if path=='health': return JSONResponse(dict(status='ok',storage='postgres' if url else 'sqlite'))
    if path=='health/dependencies': return await run_in_threadpool(health)
    try:
        d=None
        if req.method=='POST':
            body=await req.body()
            check(len(body)<=(8*1024*1024 if path=='media/transcribe' else 65536),413)
            d=json.loads(body or b'{}')
            check(isinstance(d,dict))
            validate_request(d)
        result=await run_in_threadpool(transaction,req,path,d)
        if path=='mamai/messages/stream':
            def stream():
                for event,data in [('meta',{}),('delta',result),('done',result)]:
                    yield f'event: {event}\ndata: {json.dumps(data,ensure_ascii=False)}\n\n'
            return StreamingResponse(stream(),media_type='text/event-stream')
        return JSONResponse(result)
    except HTTPException as e: return error(e.status_code,e.detail)
    except (KeyError,ValueError,TypeError,AttributeError,OverflowError):
        return error(422,'Malformed request')
    except Exception as exc:
        logging.error('Backend request failed (%s)',type(exc).__name__)
        return error(503,'Service temporarily unavailable')

def poll(ws,c,room,seq):
    with session():
        try:
            headers=ws.headers
            if not headers.get('authorization'):
                protocols=ws.scope.get('subprotocols',[])
                check(len(protocols)==2 and protocols[0]=='timemate',401)
                headers={'authorization':'Bearer '+protocols[1]}
            u=identity(headers)
            check(one('select 1 from couple_members where user_id=? and couple_id=?',u,c),403)
            with lock: ring=list(events[c,room])
            batch=[]
            if not ring and seq!=0:
                batch.append(dict(type="resync",seq=0))
            elif ring and (seq<ring[0]['seq']-1 or seq>ring[-1]['seq']):
                batch.append(dict(type='resync',seq=ring[-1]['seq']))
            else:
                for ev in ring:
                    if ev['seq']<=seq: continue
                    if ev['type'] in ('message.new','message.updated'):
                        m=one('select * from messages where id=?',ev['data']['id'])
                        if m: batch.append(dict(ev,data=visible(m,u)))
                    else: batch.append(ev)
            return u,batch
        finally: db.rollback()

async def live(ws):
    c=ws.path_params['couple_id']
    room='/room/' in ws.url.path
    joined=False
    joined_online=False
    try:
        seq=int(ws.query_params.get('since_seq',0))
        u,_=await run_in_threadpool(poll,ws,c,room,seq)
        await ws.accept(subprotocol="timemate" if not ws.headers.get("authorization") else None)
        with lock: online[c,u]+=1
        joined_online=True
        if room:
            with session(),lock:
                presence[c,u]+=1
                joined=True
                broadcast_presence(c)
        while True:
            _,batch=await run_in_threadpool(poll,ws,c,room,seq)
            for item in batch:
                await ws.send_json(item)
                seq=item['seq']
            try:
                msg=await asyncio.wait_for(ws.receive(),.2)
                if msg['type']=='websocket.disconnect': break
            except TimeoutError: pass
    except (HTTPException,ValueError):
        await ws.close(4403)
    finally:
        if joined_online:
            with lock: online[c,u]-=1
        if joined:
            with session(),lock:
                presence[c,u]-=1
                broadcast_presence(c)

def user_poll(ws,user_id,seq):
    with session():
        try:
            headers=ws.headers
            if not headers.get('authorization'):
                protocols=ws.scope.get('subprotocols',[])
                check(len(protocols)==2 and protocols[0]=='timemate',401)
                headers={'authorization':'Bearer '+protocols[1]}
            u=identity(headers)
            check(u==user_id,403)
            with lock: ring=list(user_events[user_id])
            batch=[]
            if not ring and seq!=0:
                batch.append(dict(type='resync',seq=0))
            elif ring and (seq<ring[0]['seq']-1 or seq>ring[-1]['seq']):
                batch.append(dict(type='resync',seq=ring[-1]['seq']))
            else:
                batch=[ev for ev in ring if ev['seq']>seq]
            return u,batch
        finally: db.rollback()

async def user_live(ws):
    user_id=ws.path_params['user_id']
    try:
        seq=int(ws.query_params.get('since_seq',0))
        await run_in_threadpool(user_poll,ws,user_id,seq)
        await ws.accept(subprotocol="timemate" if not ws.headers.get("authorization") else None)
        while True:
            _,batch=await run_in_threadpool(user_poll,ws,user_id,seq)
            for item in batch:
                await ws.send_json(item)
                seq=item['seq']
            try:
                msg=await asyncio.wait_for(ws.receive(),.2)
                if msg['type']=='websocket.disconnect': break
            except TimeoutError: pass
    except (HTTPException,ValueError):
        await ws.close(4403)

def guest_poll(seq):
    check(doll_guest.guest_debug_enabled(),404,'Guest device debug is disabled')
    with session():
        try:
            with lock:
                ring=list(guest_events)
            batch=[]
            if not ring and seq!=0:
                batch.append(dict(type='resync',seq=0))
            elif ring and (seq<ring[0]['seq']-1 or seq>ring[-1]['seq']):
                batch.append(dict(type='resync',seq=ring[-1]['seq']))
            else:
                batch=[ev for ev in ring if ev['seq']>seq]
            return batch
        finally:
            db.rollback()

async def guest_live(ws):
    """Unauthenticated bench-debug mirror of device.state / device.tentative_alert."""
    try:
        seq=int(ws.query_params.get('since_seq',0))
        await run_in_threadpool(guest_poll,seq)
        await ws.accept()
        while True:
            batch=await run_in_threadpool(guest_poll,seq)
            for item in batch:
                await ws.send_json(item)
                seq=item['seq']
            try:
                msg=await asyncio.wait_for(ws.receive(),.2)
                if msg['type']=='websocket.disconnect': break
            except TimeoutError: pass
    except (HTTPException,ValueError):
        await ws.close(4403)

def broadcast_presence(c):
    members=rows('select user_id from couple_members join users on users.id=user_id where couple_id=? and room_copresence_enabled=1',c)
    db.rollback()
    together=len(members)==2 and all(presence[c,x['user_id']] for x in members)
    # Frontend reads partnerInRoom; together kept for compatibility (#62).
    emit(c,'room.copresence',dict(together=together,partner_in_room=together))

def tick():
    with session(True):
        pending=[]
        try:
            active={row['id'] for row in rows('select id from couples where purge_after_at is null or purge_after_at>?',now())}
            with lock:
                for channel in list(events):
                    if channel[0] not in active: del events[channel]
                for member in list(presence):
                    if not presence[member]: del presence[member]
                for member in list(user_events):
                    if not one('select 1 from users where id=? and deleted_at is null',member):
                        del user_events[member]
            run('delete from couples where purge_after_at<=?',now())
            deliver(lambda *args:pending.append(args))
            db.commit()
            with lock:
                for event in pending: emit(*event)
            push.dispatch_async(pending,lambda c,u: online[c,u]>0)
        except Exception:
            db.rollback()
            logging.exception('Delivery sweep failed')

@contextlib.asynccontextmanager
async def lifespan(app):
    async def loop():
        while True:
            try: await run_in_threadpool(tick)
            except Exception as exc: logging.error('Sweep unavailable (%s)',type(exc).__name__)
            await asyncio.sleep(30)
    task=asyncio.create_task(loop())
    try: yield
    finally:
        task.cancel()
        with contextlib.suppress(asyncio.CancelledError): await task

routes=[Route(prefix+'{path:path}',endpoint,methods=['GET','POST'])]
routes.extend(WebSocketRoute(prefix+channel+'/live/{couple_id}',live) for channel in ('messages','room'))
routes.append(WebSocketRoute(prefix+'users/live/{user_id}',user_live))
routes.append(WebSocketRoute(prefix+'doll/guest/live',guest_live))
try:
    from fastapi import FastAPI
except ModuleNotFoundError:
    app=Starlette(routes=routes,lifespan=lifespan)
else:
    app=FastAPI(routes=routes,lifespan=lifespan,openapi_url=None)
if os.getenv('TIMEMATE_CORS_DEV','') in ('1','true','True'):
    # Dev-only browser access for `expo start --web` (native RN needs none).
    # Mirrors X:/TimeMate's development CORSMiddleware; disabled by default.
    from starlette.middleware.cors import CORSMiddleware
    app.add_middleware(
        CORSMiddleware,
        allow_origins=['*'],
        allow_methods=['GET','POST','OPTIONS'],
        allow_headers=['Authorization','Content-Type'],
    )
