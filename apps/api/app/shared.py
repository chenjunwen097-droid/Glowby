import re
import time

from .accounts import HTTPException, check, json, limit, now, uid
from .db import one, rows, run, url
from .doll_bridge import get_default_bridge, resolve_slot
from .guard import evidence, normalize, on_multimodal_metadata_persisted
from .reviews import handle_reviews


# Frontend EmotionKey set (apps/mobile placeholderSpec); capsule + status card.
EMOTIONS=('joy','excited','missing','calm','expecting','cozy','tired','sad',
          'heartbroken','anxious','angry','confused')

def visible(m,viewer=None):
    # Sealed capsule: strip body/transcript/audio for everyone except the
    # sender reading their own; emotion + has_voice stay visible (spec §6.6).
    if m['recalled_at'] or (m['message_type']=='capsule' and not m['capsule_opened_at']
                            and viewer!=m['sender_id']):
        out={k:m[k] for k in ('id','couple_id','sender_id','message_type','created_at','scheduled_deliver_at','delivered_at','recalled_at')}
        if m['message_type']=='capsule' and not m['recalled_at']:
            out['capsule_emotion']=m.get('capsule_emotion')
            out['has_voice']=bool(m.get('capsule_audio_object_key'))
        return out
    return m

def deliver(emit):
    sql="""select * from messages where delivered_at is null and scheduled_deliver_at<=?
           and recalled_at is null and couple_id in (select id from couples where unlinked_at is null)"""
    for m in rows(sql+(' FOR UPDATE SKIP LOCKED' if url else ''),now()):
        m['delivered_at']=now()
        run('update messages set delivered_at=? where id=?',m['delivered_at'],m['id'])
        emit(m['couple_id'],'message.new',visible(m))

def shared(path,u,c,d,key,emit,params):
    t=now()
    def send(event,payload):
        emit(c,event,payload)
        return payload
    if path in ('messages','common-memories') and d is None:
        sql='select * from messages where couple_id=? and delivered_at is not null'
        if path=='common-memories':
            sql+=" and message_type='capsule' and capsule_opened_at is not null and recalled_at is null and memory_removed_at is null"
        args=[c]
        if 'before' in params:
            cursor=check(one('select delivered_at,id from messages where couple_id=? and id=? and delivered_at is not null',c,params['before']),400)
            sql+=' and (delivered_at,id)<(?,?)'
            args.extend([cursor['delivered_at'],cursor['id']])
        size=int(params.get('limit',100))
        check(1<=size<=100)
        page=[visible(m,u) for m in rows(sql+' order by delivered_at desc,id desc limit ?',*args,size)]
        if page:
            marks=','.join('?' for _ in page)
            receipts=rows(f'select * from message_reads where message_id in ({marks})',*[m['id'] for m in page])
            flags={f['message_id']:f for f in rows(f'select * from message_flags where user_id=? and message_id in ({marks})',u,*[m['id'] for m in page])}
            for m in page:
                for field in ('favorite','archived'):
                    m[field]=bool(flags.get(m['id'],{}).get(field))
                m['read_by']=[r['user_id'] for r in receipts if r['message_id']==m['id']]
        return page
    if path=='capsules/pending' and d is None:
        # Sender-only view of own undelivered scheduled capsules, in full,
        # so the cancel entry survives reinstall / device switch (#62).
        return [visible(m,u) for m in rows(
            '''select * from messages where couple_id=? and sender_id=?
               and message_type='capsule' and delivered_at is null
               and recalled_at is null order by scheduled_deliver_at,id''',c,u)]
    if path=='messages':
        check(key and len(key)<=128)
        old=one('select * from messages where couple_id=? and sender_id=? and idempotency_key=?',c,u,key)
        if old: return visible(old)
        kind=d.get('message_type','text')
        check(kind in ('text','capsule','sticker','image','voice','video','file'))
        # Capsule metadata (#62): emotion / original voice / transcript.
        capsule_fields=('emotion','audio_object_key','audio_duration_sec','transcript')
        if kind!='capsule': check(not any(d.get(f) is not None for f in capsule_fields))
        emotion=d.get('emotion') if kind=='capsule' else None
        check(emotion is None or emotion in EMOTIONS)
        audio=d.get('audio_object_key') if kind=='capsule' else None
        if audio is not None:
            check(re.fullmatch(f'{c}/{u}/capsule/'+r'[a-f0-9]{32}\.m4a',audio))
        duration=d.get('audio_duration_sec') if kind=='capsule' else None
        check(duration is None or (type(duration)==int and 0<duration<=60))
        check(audio is not None or duration is None)
        transcript=d.get('transcript') if kind=='capsule' else None
        check(transcript is None or (isinstance(transcript,str) and len(transcript)<=8000))
        text=normalize(d.get('content') or '')
        # Pure-voice capsule: empty content is fine when original voice present.
        check(len(text)<=8000 and (len(text)>0 or audio is not None))
        if kind in ('image','voice','video','file'): check(re.fullmatch(f'{c}/{u}/{kind}/'+r'[a-f0-9]{32}\.[a-z0-9]+',text))
        if on_multimodal_metadata_persisted(u,c+key,text): return dict(type='support')
        if transcript and on_multimodal_metadata_persisted(u,c+key+':transcript',transcript):
            return dict(type='support')
        due=d.get('scheduled_deliver_at')
        if due is not None: check(kind=='capsule' and type(due)==int and t<due<=t+259200)
        source=d.get('source','chat')
        check(source=='chat' or (source=='mediation' and d.get('confirmed') is True))
        reply=d.get('reply_to_id')
        if reply is not None:
            check(one('select 1 from messages where id=? and couple_id=? and delivered_at is not null and recalled_at is null',reply,c),404)
        # Core-write rate limit: generous for real chat (600/h/user),
        # bounds spam + per-message push volume. Idempotent replays above
        # return before counting.
        limit('messages:'+u,600)
        mid=f'{time.time_ns():020d}'+uid()
        run('''insert into messages(id,couple_id,sender_id,content,message_type,metadata_json,idempotency_key,created_at,scheduled_deliver_at,delivered_at,capsule_emotion,capsule_audio_object_key,capsule_audio_duration_sec,capsule_transcript)
            values(?,?,?,?,?,?,?,?,?,?,?,?,?,?)''',mid,c,u,text,kind,json.dumps(dict(source=source)),key,t,due,None if due else t,emotion,audio,duration,transcript)
        if reply: run('update messages set reply_to_id=? where id=?',reply,mid)
        m=visible(one('select * from messages where id=?',mid))
        if due: return m
        if kind=='text' and one('select count(*) as n from couple_members where couple_id=? and monitoring_consent_at is not null',c)['n']==2:
            e=evidence(c)
            if e['state']=='conflict' and e['rounds']%5==0:
                if not one('select 1 from relationship_evaluations where couple_id=? and window_end_at>?',c,t-3600):
                    run('insert into relationship_evaluations(id,couple_id,state,window_end_at,expires_at) values(?,?,?,?,?)',uid(),c,'conflict',t,t+2592000)
                    send('relationship.conflict_prompt',dict(state='conflict',user_id=u))
        return send('message.new',m)
    if path.startswith('messages/'):
        _,mid,action=path.split('/')
        m=check(one('select * from messages where id=? and couple_id=? and recalled_at is null',mid,c),404)
        if action in ('favorite','archive','feedback'):
            check(m['delivered_at'])
            if action=='feedback':
                check(d['feedback'] in ('helpful','unhelpful'))
                run('delete from understanding_feedbacks where message_id=? and user_id=?',mid,u)
                run('insert into understanding_feedbacks values(?,?,?)',mid,u,d['feedback'])
            else:
                if action=='archive': check(m['capsule_opened_at'])
                field='favorite' if action=='favorite' else 'archived'
                check(type(d['enabled']) is bool)
                run(f'insert into message_flags(message_id,user_id,{field}) values(?,?,?) on conflict(message_id,user_id) do update set {field}=excluded.{field}',mid,u,int(d['enabled']))
            return dict(id=mid,updated=True)
        if action=='open':
            check(m['message_type']=='capsule' and m['delivered_at'] and u!=m['sender_id'],403)
            run('update messages set capsule_opened_at=coalesce(capsule_opened_at,?) where id=?',t,mid)
        elif action=='read':
            check(m['delivered_at'])
            run('insert into message_reads values(?,?) on conflict do nothing',mid,u)
            return send('message.read',dict(id=mid,user_id=u))
        else:
            check(u==m['sender_id'],403)
            if action=='recall':
                if m['message_type']=='capsule':
                    # delivered capsule: never recallable (spec §7); undelivered
                    # scheduled capsule: sender may cancel any time pre-delivery (§10)
                    check(not m['delivered_at'],409)
                    run("""update messages set recalled_at=?,content='',capsule_transcript=null,
                           capsule_audio_object_key=null,capsule_emotion=null where id=?""",t,mid)
                    # never delivered: partner must not learn it existed
                    return visible(one('select * from messages where id=?',mid))
                check(t-m['created_at']<=120,409)
                run("update messages set recalled_at=?,content='' where id=?",t,mid)
            elif action=='edit':
                check(t-m['created_at']<=900 and m['message_type']=='text',409)
                text=normalize(d['content'])
                check(0<len(text)<=8000)
                if on_multimodal_metadata_persisted(u,mid,text): return dict(type='support')
                run('update messages set edited_at=?,content=? where id=?',t,text,mid)
            else: raise HTTPException(404)
        return send('message.updated',visible(one('select * from messages where id=?',mid)))
    if path=='status-cards':
        if d is None:
            return rows('''select * from status_cards where couple_id=? and expires_at>?
                and superseded_at is null and removed_at is null order by created_at,id''',c,t)
        if d.get('remove') is True:
            run('''update status_cards set removed_at=? where user_id=?
                and superseded_at is null and removed_at is null''',t,u)
            return send('relationship.state_card',{'user_id':u,'removed':True})
        check(isinstance(d['note'],str) and len(d['note'])<=120)
        emotion=d.get('emotion')
        check(emotion is None or emotion in EMOTIONS)
        photo=d.get('photo_object_key')
        if photo is not None:
            check(re.fullmatch(f'{c}/{u}/image/'+r'[a-f0-9]{32}\.(jpg|jpeg|png|webp)',photo))
        if on_multimodal_metadata_persisted(u,key or uid(),d['note']): return dict(type='support')
        limit('status-cards:'+u,30)  # publish only; removal stays free
        # History is append-only: supersede the previous snapshot, never delete it.
        run('''update status_cards set superseded_at=? where user_id=?
            and superseded_at is null and removed_at is null''',t,u)
        card_id=f'{time.time_ns():020d}'+uid()
        run('''insert into status_cards(id,couple_id,user_id,note,created_at,expires_at,emotion,photo_object_key)
            values(?,?,?,?,?,?,?,?)''',card_id,c,u,d['note'],t,t+172800,emotion,photo)
        return send('relationship.state_card',
                    {'id':card_id,'user_id':u,'note':d['note'],'emotion':emotion,
                     'photo_object_key':photo,'created_at':t,'expires_at':t+172800})
    if path=='review':
        e=evidence(c)
        if e['sufficient_evidence']:
            e['prompts']=['我需要对方理解什么？','对方表达了什么需要？']
        return e
    if path=='reviews' or path.startswith('reviews/'):
        return handle_reviews(path,u,c,d,key,emit,params)
    if path=='bilateral/invitations':
        return rows('select * from invitations where couple_id=? order by created_at desc limit 30',c)
    if path=='bilateral/invite':
        limit('bilateral:'+u,30)
        invitation=uid()
        run('insert into invitations values(?,?,?,?,null)',invitation,c,u,t)
        return send('bilateral.invite',dict(user_id=u,invitation_id=invitation))
    if path=='bilateral/accept':
        invitation=d['invitation_id']
        check(run('update invitations set accepted_at=? where couple_id=? and sender_id<>? and id=? and accepted_at is null and created_at>?',t,c,u,invitation,t-86400).rowcount,409)
        return send('bilateral.accept',dict(user_id=u,invitation_id=invitation))
    if path=='room':
        return dict(state=one('select * from couple_room_states where couple_id=?',c),
                    photos=rows('select * from room_darkroom_prints where couple_id=?',c),
                    lights=rows('select * from doll_light_states where couple_id=?',c))
    if path in ('room/lamp','room/atmosphere'):
        run('insert into couple_room_states(couple_id) values(?) on conflict do nothing',c)
        if path=='room/lamp':
            run('update couple_room_states set lamp_lit_by_user_id=?,lamp_lit_at=? where couple_id=?',u,t,c)
            state=one('select * from couple_room_states where couple_id=?',c)
            # Frontend reducer reads byUserId/at (by_user_id/at pre-conversion);
            # keep the room-state row fields alongside (#62).
            return send('room.lamp_resonance',
                        dict(state,by_user_id=u,at=t))
        run('update couple_room_states set atmosphere=? where couple_id=?',d['atmosphere'][:40],c)
        return send('room.atmosphere_updated',one('select * from couple_room_states where couple_id=?',c))
    if path=='room/prints':
        slot=d['wall_slot_index']
        check(type(slot)==int and 1<=slot<=30)
        if d.get('remove') is True:
            run('delete from room_darkroom_prints where couple_id=? and wall_slot_index=?',c,slot)
            # Frontend reads slotIndex; wall_slot_index kept for compatibility.
            return send('room.print_removed',dict(slot_index=slot,wall_slot_index=slot))
        photo=d['photo_object_key']
        check(re.fullmatch(f'{c}/{u}/image/'+r'[a-f0-9]{32}\.(jpg|jpeg|png|webp)',photo))
        note=d.get('note') or ''
        check(isinstance(note,str) and len(note)<=120)
        source=d.get('source_type','upload')
        check(source in ('upload','status_card','memory'))
        if not d.get('replace') is True:
            check(not one('select 1 from room_darkroom_prints where couple_id=? and wall_slot_index=?',c,slot),409)
        run("""insert into room_darkroom_prints(couple_id,source_type,photo_object_key,negative_object_key,wall_slot_index,author_id,note,created_at)
            values(?,?,?,null,?,?,?,?)
            on conflict(couple_id,wall_slot_index) do update set
              source_type=excluded.source_type,photo_object_key=excluded.photo_object_key,
              author_id=excluded.author_id,note=excluded.note,created_at=excluded.created_at""",
            c,source,photo,slot,u,note,t)
        # Frontend reads payload.print (RoomPrintDto); legacy flat fields kept.
        print_dto=dict(id=f'{c}:{slot}',slot_index=slot,source_type=source,source_id=None,
                       photo_object_key=photo,photo_url=None,thumbnail_width=512,
                       thumbnail_height=384,note=note,author_id=u,created_at=t)
        return send('room.print_added',dict(wall_slot_index=slot,photo_object_key=photo,
                                            print=print_dto))
    if path=='doll/bind':
        check(d is not None)
        device_id=d.get('device_id')
        label=d.get('device_label') or device_id
        check(isinstance(device_id,str) and re.fullmatch(r'[A-Za-z0-9._-]{1,64}',device_id))
        slot=resolve_slot(label if isinstance(label,str) else None)
        # A device that cannot be resolved to slot A/B is not bound: driving
        # the wrong slot would light/record the wrong person's node.
        check(slot is not None,400,'device_label must identify slot A or B')
        run('delete from doll_bindings where couple_id=? and (user_id=? or slot=?)',c,u,slot)
        run('''insert into doll_bindings(couple_id,user_id,device_id,device_label,slot,online,breathing,dnd,bound_at)
            values(?,?,?,?,?,0,0,0,?)''',c,u,device_id,label,slot,t)
        return dict(binding=one('select * from doll_bindings where user_id=?',u))
    if path=='doll/device' and d is None:
        return dict(binding=one('select * from doll_bindings where user_id=?',u))
    if path=='doll/breathing':
        # Idempotent breathing-guidance toggle sent to both bound slots. The
        # phone follows the node's echoed `device.state`, never a local timer.
        check(d is not None and isinstance(d.get('active'),bool))
        slots=[r['slot'] for r in rows('select slot from doll_bindings where couple_id=? and slot in (?,?)',c,'A','B')]
        bridge=get_default_bridge();published=bridge.publish_breathing(c,slots,d['active'])
        return dict(active=d['active'],published=published,**bridge.degraded_fields())
    if path=='doll/recording':
        # Own-phone local recording flag: only this user's slot, never the partner's.
        check(d is not None and isinstance(d.get('active'),bool))
        binding=check(one('select * from doll_bindings where user_id=?',u),409,'Bind a device first')
        bridge=get_default_bridge();published=bridge.publish_recording(c,binding['slot'],d['active'])
        return dict(active=d['active'],published=published,**bridge.degraded_fields())
    if path=='doll/conflict-alerts' and d is None:
        # Device acoustic alerts are private to the bound owner (ADR-0005):
        # never surfaced on the couple channel and never scored.
        return rows('''select id,event_id,device_id,slot,occurred_at,duration_ms,confidence,created_at
            from device_tentative_alerts where user_id=? and dismissed_at is null
            order by created_at desc limit 30''',u)
    if path.startswith('doll/conflict-alerts/') and d is not None:
        parts=path.split('/')
        check(len(parts)==4 and parts[3]=='dismiss')
        alert_id=parts[2]
        result=run('update device_tentative_alerts set dismissed_at=? where id=? and user_id=? and dismissed_at is null',t,alert_id,u)
        check(result.rowcount,404)
        return dict(id=alert_id,dismissed=True)
    if path=='doll/light':
        check(d['state'] in ('miss','out','bedtime','presleep','sleep','home','offline','lost','waiting','idle','night','dnd'))
        b=d.get('brightness_percent',50)
        check(type(b)==int and 10<=b<=100)
        limit('doll-light:'+u,180)
        if d['state']=='miss': limit('doll-miss:'+u,60)
        prev=one('select state from doll_light_states where user_id=?',u)
        run('''insert into doll_light_states values(?,?,?,?,?,1,?) on conflict(user_id) do update set
          state=excluded.state,dnd_enabled=excluded.dnd_enabled,brightness_percent=excluded.brightness_percent,
          rev=doll_light_states.rev+1,heartbeat_at=excluded.heartbeat_at''',c,u,d['state'],int(bool(d.get('dnd_enabled'))),b,t)
        return send('doll_light',dict(one('select * from doll_light_states where user_id=?',u),state_changed=not prev or prev['state']!=d['state']))
    raise HTTPException(404)
