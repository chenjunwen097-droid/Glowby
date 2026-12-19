import hashlib
import logging
import time

from .accounts import now, uid
from .db import db, one, rows, run, session
from .guard import injection, normalize, risk


def compute_shard_slot(entity_id):
    return int(hashlib.sha256(entity_id.encode()).hexdigest()[:4],16)%24

def sweep(hour):
    t=now()
    with session(True):
        for table in ('account_tokens','refresh_tokens','user_private_memories','relationship_evaluations','conflict_analyses','mamai_traces','couple_invitations','status_cards'):
            run(f'delete from {table} where expires_at<=?',t)
        run('delete from couples where purge_after_at<=?',t)
        db.commit()
    cursor=''
    while True:
        with session(True):
            batch=rows('select id from users where id>? and deleted_at is null order by id limit 50',cursor)
            if not batch: break
            cursor=batch[-1]['id']
            for user in batch:
                u=user['id']
                if compute_shard_slot(u)!=hour: continue
                candidates=rows("""select content from assistant_messages where user_id=? and role='user'
                    and created_at>? group by content having count(*)>=2""",u,t-86400)
                for item in candidates:
                    s=normalize(item['content'])
                    if not s.startswith(('我希望沟通时','我喜欢沟通时')) or len(s)>240 or risk.search(s) or injection.search(s) or any(c in s for c in '<>%'): continue
                    if one('select count(*) as n from user_private_memories where user_id=?',u)['n']>=15: break
                    run("""insert into user_private_memories values(?,?,'communication_preference',?,0.5,?)
                        on conflict do nothing""",uid(),u,s,t+5184000)
            db.commit()

if __name__=='__main__':
    while True:
        try:
            sweep(time.gmtime().tm_hour)
        except Exception:
            logging.exception('Sweep failed')
        try:
            from .media import cleanup
            cleanup()
        except Exception:
            logging.exception('Media cleanup failed')
        time.sleep(3600)
