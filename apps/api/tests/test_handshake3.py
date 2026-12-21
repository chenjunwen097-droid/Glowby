import os
import unittest

from tests import _bootstrap  # noqa: F401  (test env, before app imports)
from unittest.mock import MagicMock, patch

from starlette.testclient import TestClient

from app import media
from app.accounts import now, uid
from app.db import db, one, run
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

    def test_delivered_capsule_cannot_recall(self):
        # BUG-006: immediate capsule is delivered at once; recall 1s later must 409
        m=self.post('messages',self.a,{'message_type':'capsule','content':'KEPT'})
        self.post('messages/'+m['id']+'/recall',self.a,status=409)
        row=one('select content,recalled_at from messages where id=?',m['id'])
        self.assertEqual(row['content'],'KEPT')
        self.assertIsNone(row['recalled_at'])
        self.post('messages/'+m['id']+'/open',self.b)
        self.assertEqual(self.get('messages',self.b)[0]['content'],'KEPT')
        # scheduled capsule, once delivered by tick, also cannot be recalled
        data={'message_type':'capsule','content':'LATER','scheduled_deliver_at':now()+120}
        m=self.post('messages',self.a,data)
        run('update messages set scheduled_deliver_at=1 where id=?',m['id']); db.commit()
        tick()
        self.post('messages/'+m['id']+'/recall',self.a,status=409)
        row=one('select content,recalled_at from messages where id=?',m['id'])
        self.assertEqual(row['content'],'LATER')
        self.assertIsNone(row['recalled_at'])

    def test_undelivered_capsule_cancel_anytime(self):
        # BUG-007: undelivered scheduled capsule can be cancelled past 2 minutes
        for age in (600,86400):
            data={'message_type':'capsule','content':'CANCEL','scheduled_deliver_at':now()+3600}
            m=self.post('messages',self.a,data)
            run('update messages set created_at=? where id=?',now()-age,m['id']); db.commit()
            self.post('messages/'+m['id']+'/recall',self.a)
            row=one('select recalled_at,delivered_at from messages where id=?',m['id'])
            self.assertIsNotNone(row['recalled_at'])
            self.assertIsNone(row['delivered_at'])
            # repeat cancel: already recalled, explicit 404
            self.post('messages/'+m['id']+'/recall',self.a,status=404)
            # cancelled capsule never delivers, no message.new
            run('update messages set scheduled_deliver_at=1 where id=?',m['id']); db.commit()
            tick()
            self.assertIsNone(one('select delivered_at from messages where id=?',m['id'])['delivered_at'])
        self.assertFalse([e for e in events.get((self.c,False),[]) if e['type']=='message.new'])
        self.assertEqual(self.get('messages',self.b),[])

    def test_text_recall_window_boundary(self):
        for age,status in ((119,200),(120,200),(121,409)):
            m=self.post('messages',self.a,{'content':f't{age}'})
            run('update messages set created_at=? where id=?',now()-age,m['id']); db.commit()
            self.post('messages/'+m['id']+'/recall',self.a,status=status)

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
        # Drafts must come from the model rewriting the user's own words,
        # never from a fixed template that ignores the input.
        import httpx
        req=httpx.Request('POST','https://example.test')
        reply=httpx.Response(200,request=req,json=dict(
            usage=dict(total_tokens=42),
            choices=[dict(message=dict(content=(
                '{"emotion_detected":"这句话里带着憋住的委屈，其实是想被认真听见",'
                '"gentle_draft":"我现在很难受，想慢慢跟你说。",'
                '"empathy_draft":"我知道你可能也不好受，我心里很难受，我们慢慢聊好吗？"}'
            )))]))
        with patch.dict(os.environ,DEEPSEEK_API_KEY='test-key'),patch('httpx.post',return_value=reply) as post:
            r=self.post('mamai/bilateral-relay',self.a,dict(content='我好难受，我恨你'))
        self.assertEqual(r['gentle_draft'],'我现在很难受，想慢慢跟你说。')
        self.assertEqual(r['empathy_draft'],'我知道你可能也不好受，我心里很难受，我们慢慢聊好吗？')
        # Emotion reading comes from the model, labels follow the valence,
        # and harsh words are never flagged as fine to send as-is.
        self.assertEqual(r['emotion_detected'],'这句话里带着憋住的委屈，其实是想被认真听见')
        self.assertEqual(r['gentle_label'],'推荐版本一 · 去刺留心意')
        self.assertEqual(r['empathy_label'],'推荐版本二 · 共情软着陆')
        self.assertIs(r['can_send_original_directly'],False)
        prompt=str(post.call_args.kwargs['json']['messages'])
        self.assertIn('我好难受',prompt)
        self.assertIn('我恨你',prompt)
        self.assertIn('emotion_detected',prompt)

    def test_bilateral_relay_warm_words_can_send_original(self):
        import httpx
        req=httpx.Request('POST','https://example.test')
        reply=httpx.Response(200,request=req,json=dict(
            usage=dict(total_tokens=42),
            choices=[dict(message=dict(content=(
                '{"emotion_detected":"这句话本身很温暖，表达着想靠近对方的心意",'
                '"gentle_draft":"突然好想你，想抱抱你。",'
                '"empathy_draft":"这会儿满脑子都是你，忙完了多说会儿话好不好？"}'
            )))]))
        with patch.dict(os.environ,DEEPSEEK_API_KEY='test-key'),patch('httpx.post',return_value=reply):
            r=self.post('mamai/bilateral-relay',self.a,dict(content='突然好想你'))
        self.assertEqual(r['valence'],'warm_or_neutral')
        self.assertEqual(r['gentle_label'],'推荐版本一 · 更细腻温暖')
        self.assertEqual(r['empathy_label'],'推荐版本二 · 更自然俏皮')
        self.assertIs(r['can_send_original_directly'],True)

    def test_bilateral_relay_missing_emotion_is_honest_503(self):
        # A model reply without the emotion reading is unusable; the
        # endpoint must fail honestly instead of inventing one.
        import httpx
        req=httpx.Request('POST','https://example.test')
        reply=httpx.Response(200,request=req,json=dict(
            usage=dict(total_tokens=42),
            choices=[dict(message=dict(content=(
                '{"gentle_draft":"我现在很难受，想慢慢跟你说。",'
                '"empathy_draft":"我知道你可能也不好受，我们慢慢聊好吗？"}'
            )))]))
        with patch.dict(os.environ,DEEPSEEK_API_KEY='test-key'),patch('httpx.post',return_value=reply):
            self.post('mamai/bilateral-relay',self.a,dict(content='我好难受'),503)

    def test_bilateral_relay_unavailable_is_honest_503(self):
        # No model key configured (bootstrap clears them): the endpoint must
        # fail honestly instead of returning template drafts.
        self.post('mamai/bilateral-relay',self.a,dict(content='我好难受，我恨你'),503)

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
