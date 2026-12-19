import os
import unittest

os.environ.update(LOCAL_DB=':memory:',DEV_CODES='1',ENVIRONMENT='test',JWT_SECRET='test')
for k in ('DATABASE_URL','SMTP_HOST','DEEPSEEK_API_KEY','ZHIPU_API_KEY'): os.environ.pop(k,None)
from unittest.mock import MagicMock, patch

from starlette.testclient import TestClient

from app import media
from app.accounts import now, uid
from app.db import db, run
from app.main import app, events, tick

base='/api/v1/'

class Handshake3(unittest.TestCase):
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
        return self.post('auth/verify',data=dict(email=email,code=code))['access_token']

    def test_ws_replay_missed_and_boundary(self):
        ids=[self.post('messages',self.a,dict(content=f'm{i}'))['id'] for i in range(3)]
        path=base+'messages/live/'+self.c+'?since_seq=1'
        with self.client.websocket_connect(path,headers={'Authorization':'Bearer '+self.b}) as ws:
            got=[ws.receive_json() for _ in range(2)]
        self.assertEqual([g['seq'] for g in got],[2,3])
        self.assertEqual([g['data']['id'] for g in got],ids[1:])

    def test_ws_ring_overflow_resync(self):
        for i in range(130):
            self.post('messages',self.a,dict(content=f'm{i}'))
        self.assertEqual(len(events[self.c,False]),128)
        # since_seq older than ring oldest-1: must resync, not silently skip
        path=base+'messages/live/'+self.c+'?since_seq=1'
        with self.client.websocket_connect(path,headers={'Authorization':'Bearer '+self.b}) as ws:
            first=ws.receive_json()
        self.assertEqual(first['type'],'resync')
        self.assertEqual(first['seq'],130)
        # boundary: since_seq == oldest-1 replays exactly the ring
        path=base+'messages/live/'+self.c+'?since_seq=2'
        with self.client.websocket_connect(path,headers={'Authorization':'Bearer '+self.b}) as ws:
            first=ws.receive_json()
        self.assertEqual(first['seq'],3)

    def test_recall_edit_windows(self):
        m=self.post('messages',self.a,dict(content='x'))
        run('update messages set created_at=? where id=?',now()-120,m['id']); db.commit()
        self.post('messages/'+m['id']+'/recall',self.a)
        m=self.post('messages',self.a,dict(content='y'))
        run('update messages set created_at=? where id=?',now()-121,m['id']); db.commit()
        self.post('messages/'+m['id']+'/recall',self.a,status=409)
        run('update messages set created_at=? where id=?',now()-900,m['id']); db.commit()
        self.post('messages/'+m['id']+'/edit',self.a,dict(content='y2'))
        run('update messages set created_at=? where id=?',now()-901,m['id']); db.commit()
        self.post('messages/'+m['id']+'/edit',self.a,dict(content='y3'),409)

    def test_capsule_ws_replay_stripped(self):
        data=dict(message_type='capsule',content='TOPSECRET',scheduled_deliver_at=now()+120)
        m=self.post('messages',self.a,data)
        run('update messages set scheduled_deliver_at=1 where id=?',m['id']); db.commit()
        tick()
        path=base+'messages/live/'+self.c+'?since_seq=0'
        with self.client.websocket_connect(path,headers={'Authorization':'Bearer '+self.b}) as ws:
            ev=ws.receive_json()
        self.assertNotIn('TOPSECRET',str(ev))
        for field in ('content','metadata_json','transcript','audio_url'):
            self.assertNotIn(field,ev['data'])
        rest=self.get('messages',self.b)
        self.assertNotIn('TOPSECRET',str(rest))
        self.assertNotIn('content',rest[0])

    def test_bilateral_relay_two_drafts(self):
        r=self.post('mamai/bilateral-relay',self.a,dict(content='你总是这样，我很失望'))
        self.assertTrue(r['gentle_draft'])
        self.assertTrue(r['empathy_draft'])
        self.assertNotEqual(r['gentle_draft'],r['empathy_draft'])

    def test_presign_quota(self):
        s3=MagicMock(); s3.generate_presigned_url.return_value='https://mock.test/'
        with patch.dict(os.environ,S3_PUBLIC_ENDPOINT='https://media.test',S3_ENDPOINT='http://minio:9000'),patch.object(media,'client',return_value=s3):
            self.post('media/presign',self.a,dict(kind='image',filename='a.jpg',size=10485760))
            self.post('media/presign',self.a,dict(kind='image',filename='a.jpg',size=10485761),400)
            self.post('media/presign',self.a,dict(kind='voice',filename='a.m4a',size=10,duration=60))
            self.post('media/presign',self.a,dict(kind='voice',filename='a.m4a',size=10,duration=61),400)
            self.post('media/presign',self.a,dict(kind='video',filename='a.mp4',size=52428801,duration=10),400)

if __name__=='__main__':
    unittest.main()
