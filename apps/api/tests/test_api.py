import os
import unittest

from tests import _bootstrap  # noqa: F401  (test env, before app imports)
from starlette.testclient import TestClient

from app.accounts import now, uid
from app.db import db, one, run
from app.main import app, events, tick

base='/api/v1/'

class Flow(unittest.TestCase):
    def setUp(self):
        run('delete from limits')
        db.commit()
        self.client=TestClient(app)
        self.a,self.b=self.signup(),self.signup()
        self.c=self.post('couples/join',self.b,self.post('couples/invite',self.a))['couple_id']

    def post(self,path,user='',data=None,status=200,key=None):
        r=self.client.post(base+path,json=data or {},headers={'Authorization':'Bearer '+user,'Idempotency-Key':key or uid()})
        self.assertEqual(r.status_code,status,r.text)
        return r.json()

    def get(self,path,user):
        r=self.client.get(base+path,headers={'Authorization':'Bearer '+user})
        self.assertEqual(r.status_code,200,r.text)
        return r.json()

    def signup(self):
        email=uid()+'@demo.com'
        code=self.post('auth/register',data=dict(email=email,password='testonly1'))['dev_code']
        self.tokens=self.post('auth/verify',data=dict(email=email,code=code))
        return self.tokens['access_token']

    def test_rotation(self):
        data=dict(refresh_token=self.tokens['refresh_token'])
        new=self.post('auth/refresh',data=data)
        self.post('auth/refresh',data=data,status=409)
        self.get('me',new['access_token'])
        run('update refresh_tokens set grace_until=1 where grace_until is not null')
        self.post('auth/refresh',data=data,status=401)
        self.post('me',new['access_token'],status=401)

    def test_pair(self):
        self.post('couples/unlink',self.a)
        self.post('couples/restore',self.b)
        self.post('messages',self.b,dict(content='hi'),423)
        self.post('couples/restore',self.a)
        self.post('messages',self.b,dict(content='hi'))
        self.post('messages',self.signup(),dict(content='no'),403)

    def test_release(self):
        self.post('couples/unlink',self.a)
        data=self.post('couples/invite',self.signup())
        self.post('couples/join',self.a,data,409)
        self.post('couples/join',self.a,dict(data,confirm_release=self.c))
        self.assertIsNone(self.get('me',self.b)['relationship'])

    def test_capsule(self):
        data=dict(message_type='capsule',content='SECRET',scheduled_deliver_at=now()+120)
        m=self.post('messages',self.a,data,key='retry')
        self.assertEqual(m,self.post('messages',self.a,data,key='retry'))
        self.assertNotIn('content',m)
        self.assertEqual(self.get('messages',self.b),[])
        action='messages/'+m['id']+'/open'
        self.post(action,self.b,status=403)
        run('update messages set scheduled_deliver_at=1 where id=?',m['id'])
        tick()
        tick()
        self.assertEqual(len(events[self.c,False]),1)
        self.assertNotIn('SECRET',str(events[self.c,False]))
        self.assertNotIn('SECRET',str(self.get('messages',self.b)))
        self.assertEqual(self.get('common-memories',self.a),[])
        self.post(action,self.a,status=403)
        self.post(action,self.b)
        self.assertEqual(self.get('common-memories',self.a)[0]['content'],'SECRET')

    def test_replay(self):
        m=self.post('messages',self.a,dict(content='secret'))
        self.post('messages/'+m['id']+'/recall',self.a)
        with self.client.websocket_connect(base+'messages/live/'+self.c,headers={'Authorization':'Bearer '+self.b}) as ws:
            self.assertNotIn('secret',str(ws.receive_json()))

    def test_support(self):
        self.post('messages',self.a,dict(content='我想自杀'),key='same')
        self.post('messages',self.a,dict(content='我想自杀'),key='same')
        self.assertEqual(len(self.get('mamai/messages',self.a)),1)
        self.assertEqual(self.get('mamai/messages',self.b),[])
        self.assertEqual(self.get('messages',self.b),[])
        self.assertFalse(events[self.c,False])

    def test_room(self):
        user=self.get('me',self.a)['user']['id']
        for i in range(1,32):
            d=dict(wall_slot_index=i,photo_object_key=f'{self.c}/{user}/image/{uid()}.jpg')
            run('insert into uploads values(?,?,?,?,?,1)',d['photo_object_key'],user,self.c,100,now()+300)
            db.commit()
            self.post('room/prints',self.a,d,200 if i<=30 else 400)
        d['wall_slot_index']=1
        self.post('room/prints',self.a,d,409)
        self.post('room/prints',self.a,dict(d,replace=True))
        self.assertEqual(len(self.get('room',self.b)['photos']),30)
        self.post('doll/light',self.a,dict(state='miss'))
        self.assertEqual(self.get('room',self.b)['lights'][0]['state'],'miss')

    def test_guard(self):
        self.post('review',self.a,status=403)
        for u in (self.a,self.b): self.post('couples/consent',u,dict(enabled=True))
        self.assertFalse(self.get('review',self.a)['sufficient_evidence'])
        self.post('status-cards',self.a,dict(note='a'*121),400)
        self.post('media/presign',self.a,dict(kind='file',filename='bad.exe',size=1),400)
        self.post('messages',self.a,dict(source='mediation',content='hi'),400)
        self.post('messages',self.a,dict(source='mediation',content='hi',confirmed=True))
        self.assertEqual(self.get('messages',self.b)[0]['content'],'hi')

    def test_reset(self):
        email=self.get('me',self.a)['user']['email']
        run('delete from limits')
        code=self.post('auth/forgot',data=dict(email=email))['dev_code']
        self.post('auth/forgot',data=dict(email=email),status=429)
        new=self.post('auth/reset',data=dict(email=email,code=code,password='newpass000'))
        self.post('me',self.a,status=401)
        self.get('me',new['access_token'])
        self.post('auth/login',data=dict(email=email,password='newpass000'))

    def test_exhaust(self):
        email='locked@example.com'
        code=self.post('auth/register',data=dict(email=email,password='newpass000'))['dev_code']
        for _ in range(5):
            self.post('auth/verify',data=dict(email=email,code='wrong'),status=400)
        self.post('auth/verify',data=dict(email=email,code=code),status=400)
        outsider=self.signup()
        for _ in range(10): self.post('couples/join',outsider,dict(code='wrong'),400)
        self.post('couples/join',outsider,dict(code='wrong'),429)

    def test_stream(self):
        headers={'Authorization':'Bearer '+self.a,'Idempotency-Key':'one'}
        data=dict(content='hello')
        r=self.client.post(base+'mamai/messages/stream',json=data,headers=headers)
        self.assertEqual([line for line in r.text.splitlines() if line.startswith('event:')],['event: meta','event: delta','event: done'])
        self.post('mamai/messages',self.a,data,key='one')
        self.assertEqual(len(self.get('mamai/messages',self.a)),2)

    def test_purge(self):
        self.post('messages',self.a,dict(content='abc'))
        self.post('couples/unlink',self.b)
        run('update couples set purge_after_at=1 where id=?',self.c)
        tick()
        self.assertIsNone(self.get('me',self.a)['relationship'])
        self.assertIsNone(one('select * from messages where couple_id=?',self.c))

    def test_expiry(self):
        m=self.post('messages',self.a,dict(content='test'))
        run('update messages set created_at=? where id=?',now()-901,m['id'])
        db.commit()
        for action in ['edit','recall']:
            self.post('messages/'+m['id']+'/'+action,self.a,dict(content='edited'),409)
        self.post('messages',self.a,dict(content='late',message_type='capsule',scheduled_deliver_at=now()+259205),400)

    def test_jobs(self):
        from app.jobs import compute_shard_slot, sweep
        from app.knowledge import rrf
        self.assertEqual(rrf([['a','b'],['b','c']],['a'])[0],'b')
        u=self.get('me',self.a)['user']['id']
        for _ in range(2): self.post('mamai/messages',self.a,dict(content='我希望沟通时先听完'))
        sweep(compute_shard_slot(u))
        self.assertEqual(one('select count(*) as n from user_private_memories where user_id=?',u)['n'],1)

    def test_room_socket(self):
        with self.client.websocket_connect(base+'room/live/'+self.c,headers={'Authorization':'Bearer '+self.a}) as ws:
            self.assertEqual(ws.receive_json()['type'],'room.copresence')
            self.post('room/lamp',self.b)
            self.assertEqual(ws.receive_json()['type'],'room.lamp_resonance')

    def test_consent_window(self):
        for u in (self.a,self.b): self.post('couples/consent',u,dict(enabled=True))
        run('update couple_members set monitoring_consent_at=? where couple_id=?',now()-2,self.c)
        db.commit()
        for _ in range(5):
            for u in (self.a,self.b): self.post('messages',u,dict(content='我很失望，你总是忽略我的感受'))
        self.assertTrue(self.get('review',self.a)['sufficient_evidence'])
        self.assertEqual(sum(e['type']=='relationship.conflict_prompt' for e in events[self.c,False]),1)
        self.post('couples/consent',self.a,dict(enabled=False))
        self.post('review',self.b,status=403)

    def test_secure_defaults(self):
        from app.config import validate
        env=dict(ENVIRONMENT='production',JWT_SECRET='short')
        with self.assertRaisesRegex(RuntimeError,'JWT_SECRET'): validate(env)
        env.update(JWT_SECRET=uid()+uid()+'0123456789abcdef')
        with self.assertRaisesRegex(RuntimeError,'SMTP_HOST'): validate(env)
        env.update(SMTP_HOST='smtp.test',SMTP_USER='x',SMTP_PASSWORD='123',DATABASE_URL='postgresql://db',S3_PUBLIC_ENDPOINT='https://media.test')
        validate(env)
        with self.assertRaisesRegex(RuntimeError,'DEV_CODES'): validate(dict(env,DEV_CODES='1'))

    def test_slow_model(self):
        import threading
        from concurrent.futures import ThreadPoolExecutor
        from unittest.mock import patch
        entered,release=threading.Event(),threading.Event()
        def slow(*args):
            entered.set()
            if not release.wait(6): raise TimeoutError()
            return 'ok'
        with patch('app.guard.companion',side_effect=slow), ThreadPoolExecutor(3) as pool:
            with self.client.websocket_connect(base+'messages/live/'+self.c,headers={'Authorization':'Bearer '+self.a}) as ws:
                job=pool.submit(self.post,'mamai/messages',self.a,dict(content='hello'))
                try:
                    self.assertTrue(entered.wait(2))
                    msg=pool.submit(self.post,'messages',self.b,dict(content='fast')).result(2)
                    self.assertEqual(pool.submit(ws.receive_json).result(2)['data']['id'],msg['id'])
                    self.assertFalse(job.done())
                finally: release.set()
                self.assertEqual(job.result(2)['content'],'ok')

    def test_browser_resync(self):
        from starlette.websockets import WebSocketDisconnect
        path=base+'messages/live/'+self.c+'?since_seq=98'
        with self.assertRaises(WebSocketDisconnect):
            with self.client.websocket_connect(path,subprotocols=['timemate','invalid']): pass
        with self.client.websocket_connect(path,subprotocols=['timemate',self.a]) as ws:
            self.assertEqual(ws.accepted_subprotocol,'timemate')
            self.assertEqual(ws.receive_json(),dict(type='resync',seq=0))
            self.post('messages',self.b,dict(content='new'))
            self.assertEqual(ws.receive_json()['seq'],1)

    def test_media_flow(self):
        from unittest.mock import MagicMock, patch

        from app import media
        s3=MagicMock()
        s3.generate_presigned_url.return_value='https://mock.test/'
        with patch.dict(os.environ,S3_PUBLIC_ENDPOINT='https://media.test',S3_ENDPOINT='http://minio:9000'),patch.object(media,'client',return_value=s3):
            for kind,filename,header in [('image','a.jpg',bytes.fromhex('ffd8ff')),('voice','a.m4a',b'0000ftyp')]:
                obj=self.post('media/presign',self.a,dict(kind=kind,filename=filename,size=10,duration=4))['object_key']
                data=dict(content=obj,message_type=kind)
                self.post('messages',self.b,data,422)
                self.post('messages',self.a,dict(data,content=obj+'x'),422)
                s3.head_object.return_value=dict(ContentLength=11,ETag='1')
                self.post('messages',self.a,data,422)
                s3.head_object.return_value=dict(ContentLength=10,ETag='1')
                s3.get_object.return_value['Body'].read.return_value=b'wrong'
                self.post('messages',self.a,data,422)
                s3.get_object.return_value['Body'].read.return_value=header
                mid=self.post('messages',self.a,data)['id']
                download=dict(message_id=mid)
                self.post('media/presign',self.b,download)
                self.assertEqual(s3.generate_presigned_url.call_args.args[0],'get_object')
                run('update messages set delivered_at=null where id=?',mid)
                db.commit()
                self.post('media/presign',self.b,download,404)
                run('update messages set delivered_at=? where id=?',now(),mid)
                db.commit()
                self.post('messages/'+mid+'/recall',self.a)
                self.post('media/presign',self.b,download,404)
            self.assertEqual(s3.copy_object.call_count,2)
            run('delete from couples where id=?',self.c)
            run('update uploads set expires_at=1 where pair_id=?',self.c)
            db.commit()
            s3.delete_object.side_effect=OSError()
            with self.assertRaises(media.HTTPException): media.cleanup()
            self.assertTrue(one('select 1 from pending_cleanup'))
            s3.delete_object.side_effect=None
            media.cleanup()
            self.assertFalse(one('select 1 from pending_cleanup'))

    def test_account_collision(self):
        from unittest.mock import patch
        email=uid()+'@demo.com'
        first=dict(email=email,password='original1')
        self.post('auth/register',data=first)
        run('delete from limits')
        code=self.post('auth/register',data=dict(first,password='changed2'))['dev_code']
        self.post('auth/verify',data=dict(email=email,code=code))
        # Account pre-hijack guard: unverified re-registration only resends
        # the code; the first password stays live, the second one must not.
        self.post('auth/login',data=dict(first,password='changed2'),status=401)
        self.post('auth/login',data=first)
        a,b=self.signup(),self.signup()
        with patch('app.accounts.secrets.randbelow',side_effect=[123456,123456,654321]):
            self.assertEqual(self.post('couples/invite',a)['code'],'123456')
            self.assertEqual(self.post('couples/invite',b)['code'],'654321')

    def test_page_and_receipt(self):
        first=self.post('messages',self.a,dict(content='one'))
        second=self.post('messages',self.b,dict(content='two',reply_to_id=first['id']))
        self.post('messages/'+first['id']+'/read',self.b)
        self.post('messages/'+first['id']+'/favorite',self.b,dict(enabled=True))
        self.assertEqual(self.get('messages?limit=1',self.a)[0]['reply_to_id'],first['id'])
        item=self.get('messages?limit=1&before='+second['id'],self.a)[0]
        self.assertEqual(item['id'],first['id'])
        self.assertTrue(item['read_by'])
        self.assertFalse(item['favorite'])
        self.assertTrue(self.get('messages',self.b)[1]['favorite'])

    def test_private_context(self):
        from unittest.mock import patch
        with patch('app.guard.companion',return_value='OK') as model:
            self.post('mamai/messages',self.a,dict(content='private A'))
            self.post('mamai/messages',self.b,dict(content='private B'))
            self.post('mamai/messages',self.a,dict(content='continue'))
            history=str(model.call_args.args[2])
            self.assertIn('private A',history)
            self.assertNotIn('private B',history)
        with patch('app.guard.relay_drafts',return_value=dict(gentle_draft='迟到时我会担心，下次提前跟我说好吗？',empathy_draft='我知道你可能忙，迟到时我有点不安。')):
            self.assertEqual(self.post('mamai/bilateral-relay',self.a,dict(content='你总是迟到'))['valence'],'harsh_or_blaming')
        invite=self.post('bilateral/invite',self.a)
        self.assertEqual(self.get('bilateral/invitations',self.b)[0]['id'],invite['invitation_id'])
        self.post('bilateral/accept',self.a,invite,409)
        self.post('bilateral/accept',self.b,invite)

    def test_account_lifecycle(self):
        user=self.signup()
        self.post('me',user,dict(nickname='Leo'))
        self.assertEqual(self.get('me/export',user)['user']['nickname'],'Leo')
        data=dict(confirm='DELETE',password='testonly1')
        self.post('me/delete',self.a,data,409)
        self.post('me/delete',user,data)
        self.post('me',user,status=401)

    def test_refresh_race(self):
        from concurrent.futures import ThreadPoolExecutor
        def refresh(_):
            return self.client.post(base+'auth/refresh',json=dict(refresh_token=self.tokens['refresh_token'])).status_code
        with ThreadPoolExecutor(2) as pool:
            self.assertEqual(sorted(pool.map(refresh,range(2))),[200,409])

    def test_model_retries(self):
        from unittest.mock import patch

        import httpx

        from app.guard import companion
        req=httpx.Request('POST','https://example.test')
        usage=dict(calls=0,tokens=0)
        replies=[httpx.Response(502,request=req),httpx.Response(200,request=req,
                 json=dict(usage=dict(total_tokens=27),choices=[dict(message=dict(content='你好'))]))]
        with patch.dict(os.environ,DEEPSEEK_API_KEY='fake'),patch('app.guard.httpx.post',side_effect=replies):
            self.assertEqual(companion('测试',usage=usage),'你好')
            self.assertEqual(usage,dict(calls=2,tokens=27,provider='DEEPSEEK'))

    def test_smtp_outside_transaction(self):
        import threading
        from concurrent.futures import ThreadPoolExecutor
        from unittest.mock import patch
        started,release=threading.Event(),threading.Event()
        def slow(*args):
            started.set()
            if not release.wait(5): raise TimeoutError()
        with patch.dict(os.environ,SMTP_HOST='test',SMTP_USER='a@example.test',SMTP_PASSWORD='fake'),patch('app.accounts.smtplib.SMTP_SSL') as smtp, ThreadPoolExecutor(2) as pool:
            smtp.return_value.__enter__.return_value.send_message.side_effect=slow
            task=pool.submit(self.post,'auth/register','',dict(email='smtp@example.test',password='password'))
            try:
                self.assertTrue(started.wait(2))
                self.assertTrue(pool.submit(self.get,'me',self.b).result(2)['user'])
            finally: release.set()
            self.assertNotIn('dev_code',task.result(2))

    def test_limits_per_email(self):
        email=self.get('me',self.a)['user']['email']
        from app.accounts import digest
        for _ in range(15): run('insert into limits values(?,?)','login-account:'+digest(email),now())
        db.commit()
        self.post('auth/login',data=dict(email=email,password='testonly1'),status=429)

    def test_media_avatar(self):
        from unittest.mock import MagicMock, patch
        s3=MagicMock()
        s3.generate_presigned_url.return_value='https://mock.test/'
        with patch.dict(os.environ,S3_PUBLIC_ENDPOINT='https://media.test'),patch('app.media.client',return_value=s3):
            data=dict(avatar=True,kind='image',filename='pic.png',size=50)
            key=self.post('media/presign',self.a,data)['object_key']
            s3.head_object.return_value=dict(ContentLength=50,ETag='etag')
            s3.get_object.return_value['Body'].read.return_value=b'\x89PNG\r\n\x1a\n'
            user=self.post('me',self.a,dict(avatar_key=key))['user']
            self.assertEqual(user['avatar_key'],key)
            download=dict(download_avatar=True,user_id=user['id'])
            self.post('media/presign',self.b,download)
            self.post('media/presign',self.signup(),download,403)

    def test_unverified_reset(self):
        email=uid()+'@demo.com'
        self.post('auth/register',data=dict(email=email,password='old-pass-123'))
        run('delete from limits'); db.commit()
        code=self.post('auth/forgot',data=dict(email=email))['dev_code']
        self.post('auth/reset',data=dict(email=email,code=code,password='new-pass-456'))
        tokens=self.post('auth/login',data=dict(email=email,password='new-pass-456'))
        self.assertTrue(self.get('me',tokens['access_token'])['user'])

    def test_login_success_not_limited(self):
        email=uid()+'@demo.com'
        code=self.post('auth/register',data=dict(email=email,password='demo-only-123'))['dev_code']
        self.post('auth/verify',data=dict(email=email,code=code))
        for _ in range(16):
            self.post('auth/login',data=dict(email=email,password='demo-only-123'))

    def test_bilateral_expiry(self):
        invitation=self.post('bilateral/invite',self.a)['invitation_id']
        run('update invitations set created_at=? where id=?',now()-90000,invitation)
        db.commit()
        self.post('bilateral/accept',self.b,dict(invitation_id=invitation),409)
        invitation=self.post('bilateral/invite',self.a)['invitation_id']
        self.post('bilateral/accept',self.b,dict(invitation_id=invitation))

    def test_export_pagination(self):
        for i in range(3):
            self.post('messages',self.a,dict(content='export-'+str(i)))
        page=self.get('me/export?limit=2&offset=0',self.a)
        self.assertEqual(len(page['messages']),2)
        page=self.get('me/export?limit=2&offset=2',self.a)
        self.assertEqual(len(page['messages']),1)
