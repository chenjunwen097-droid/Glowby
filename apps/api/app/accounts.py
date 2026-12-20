import base64
import hashlib
import hmac
import json
import os
import re
import secrets
import smtplib
import time
from email.message import EmailMessage

from starlette.exceptions import HTTPException

from .db import one, run


def now(): return int(time.time())
def uid(): return secrets.token_hex(16)
from .config import production, secret
from .validation import check


def digest(value): return hmac.digest(secret,value.encode(),'sha256').hex()
def encode(data): return base64.urlsafe_b64encode(data).decode().rstrip('=')
def sign(body): return encode(hmac.digest(secret,body.encode(),'sha256'))

def password(value,salt=None):
    check(isinstance(value,str) and 8<=len(value)<=256)
    salt=salt or uid()
    return salt+':'+hashlib.scrypt(value.encode(),salt=salt.encode(),n=16384,r=8,p=1).hex()

def issue(user,family=None,parent=None):
    token=secrets.token_urlsafe(40)
    family=family or uid()
    run('insert into refresh_tokens values(?,?,?,?,null,?)',digest(token),user['id'],family,parent,now()+90*86400)
    claims=dict(sub=user['id'],exp=now()+14400,v=user['version'],sid=family)
    body='eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.'+encode(json.dumps(claims).encode())
    return dict(access_token=body+'.'+sign(body),refresh_token=token,user_id=user['id'])

def identity(headers):
    auth=headers.get('authorization','')
    body,_,sig=auth.removeprefix('Bearer ').rpartition('.')
    check(auth.startswith('Bearer ') and sig.isascii() and hmac.compare_digest(sign(body),sig),401)
    claims=json.loads(base64.urlsafe_b64decode(body.split('.')[1]+'==='))
    check(claims['exp']>now() and one('select 1 from users join refresh_tokens on users.id=user_id where users.id=? and version=? and token_family_id=? and deleted_at is null',claims['sub'],claims['v'],claims['sid']),401)
    return claims['sub']

def limit(bucket,count,seconds=3600,record=True):
    run('delete from limits where ts<=?',now()-3600)
    check(one('select count(*) as n from limits where bucket=? and ts>?',bucket,now()-seconds)['n']<count,429)
    if record: run('insert into limits values(?,?)',bucket,now())

def auth(action,data,ip,after_commit):
    t=now()
    if action in ('refresh','logout'):
        tid=digest(data['refresh_token'])
        row=check(one('select * from refresh_tokens where id=? and expires_at>?',tid,t),401)
        family=row['token_family_id']
        if action=='logout' or row['grace_until']:
            if action=='refresh' and row['grace_until']>=t:
                raise HTTPException(409,'Refresh already in flight')
            run('delete from refresh_tokens where token_family_id=?',family)
            check(action=='logout',401)
            return {}
        run('update refresh_tokens set grace_until=? where id=?',t+15,tid)
        return issue(one('select * from users where id=?',row['user_id']),family,tid)
    email=data['email'].strip().lower()
    check(len(email)<=254 and re.fullmatch(r'[^@\s<>;,]+@[^@\s<>;,]+\.[^@\s<>;,]+',email))
    user=one('select * from users where email=?',email)
    if action in ('register','forgot'):
        limit('mail:'+ip,10)
        limit('email:'+email,1,60)
        purpose='verify' if action=='register' else 'reset'
        code=f'{secrets.randbelow(1000000):06}'
        result={'accepted':True}
        if purpose=='verify':
            if user and user['email_verified_at']: return result
            if user:
                # Unverified re-registration only resends the code; it must
                # not overwrite password/nickname. Otherwise anyone could
                # re-register a victim's unverified email with their own
                # password and own the account once the victim enters the
                # freshest emailed code (account pre-hijack). A user who
                # forgot the first password verifies first, then resets it
                # via forgot/reset, which proves mailbox ownership.
                check(isinstance(data['password'],str) and 8<=len(data['password'])<=256)
            else:
                run('insert into users(id,email,password_hash,nickname) values(?,?,?,?)',uid(),email,password(data['password']),data.get('nickname','')[:48])
        elif not user: return result
        run('delete from account_tokens where email=?',email)
        run('insert into account_tokens values(?,?,?,?,0)',email,purpose,digest(code),t+900)
        if os.getenv('SMTP_HOST'):
            msg=EmailMessage()
            msg['To'],msg['From'],msg['Subject']=email,os.environ['SMTP_USER'],'TimeMate '+purpose
            msg.set_content(code)
            def deliver_email():
                with smtplib.SMTP_SSL(os.environ['SMTP_HOST'],465,timeout=5) as smtp:
                    smtp.login(os.environ['SMTP_USER'],os.environ['SMTP_PASSWORD'])
                    smtp.send_message(msg)
            after_commit.append(deliver_email)
        elif os.getenv('DEV_CODES')=='1' and not production:
            result['dev_code']=code
        else: raise RuntimeError('SMTP required')
        return result
    if action=='login':
        limit('login:'+ip,30,record=False)
        limit('login-account:'+digest(email),15,record=False)
        if not (user and user['email_verified_at'] and hmac.compare_digest(user['password_hash'],password(data['password'],user['password_hash'].split(':')[0]))):
            limit('login:'+ip,30)
            limit('login-account:'+digest(email),15)
            raise HTTPException(401,'Invalid credentials')
    else:
        check(action in ('verify','reset'),404)
        row=check(one('select * from account_tokens where email=? and purpose=? and expires_at>? and tries<5',email,action,t))
        if not hmac.compare_digest(row['digest'],digest(data['code'])):
            run('update account_tokens set tries=tries+1 where email=?',email)
            raise HTTPException(400,'Invalid code')
        if action=='reset':
            run('update users set password_hash=?,version=version+1,email_verified_at=coalesce(email_verified_at,?) where email=?',password(data['password']),t,email)
            run('delete from refresh_tokens where user_id=?',user['id'])
        else: run('update users set email_verified_at=? where email=?',t,email)
        run('delete from account_tokens where email=?',email)
        user=one('select * from users where email=?',email)
    return issue(user)

def membership(u):
    # partner_monitoring_consent_at lets each side see whether mutual guard
    # consent is actually in effect; without it the client can never show
    # the guard as active.
    return one('''select couples.id,couples.unlinked_at,couples.purge_after_at,
        couple_members.couple_id,couple_members.user_id,
        couple_members.monitoring_consent_at,couple_members.undo,
        partner.user_id as partner_id,partner.monitoring_consent_at as partner_monitoring_consent_at,
        partner_user.nickname as partner_nickname,partner_user.avatar_key as partner_avatar_key
        from couples join couple_members on couples.id=couple_members.couple_id
        left join couple_members partner
          on partner.couple_id=couples.id and partner.user_id<>couple_members.user_id
        left join users partner_user on partner_user.id=partner.user_id
        where couple_members.user_id=?''',u)

def pair(action,u,d):
    m=membership(u)
    t=now()
    if action=='invite/active':
        row=one('select expires_at from couple_invitations where user_id=? and expires_at>?',u,t)
        return dict(active=bool(row),expires_at=row['expires_at'] if row else None)
    if action=='invite':
        check(not m,409)
        limit('invite:'+u,30)
        run('delete from couple_invitations where user_id=? or expires_at<=?',u,t)
        for _ in range(12):
            code=f'{secrets.randbelow(1000000):06}'
            if run('insert into couple_invitations values(?,?,?) on conflict do nothing',digest(code),u,t+86400).rowcount:
                return dict(code=code,expires_at=t+86400)
        raise HTTPException(503,'Retry invitation later')
    if action=='join':
        limit('join:'+u,10,record=False)
        inv=one('select * from couple_invitations where digest=? and expires_at>?',digest(d['code']),t)
        if not inv or inv['user_id']==u:
            limit('join:'+u,10)
            raise HTTPException(400,'Invalid invitation')
        other=inv['user_id']
        check(not membership(other),409)
        if m:
            check(m['unlinked_at'] and d.get('confirm_release')==m['id'],409,'Confirm release with previous couple ID')
            run('delete from couples where id=?',m['id'])
        c=uid()
        run('insert into couples(id) values(?)',c)
        for member in (u,other):
            run('insert into couple_members(couple_id,user_id) values(?,?)',c,member)
            run('delete from couple_invitations where user_id=?',member)
        return dict(couple_id=c)
    c=check(m,403)['id']
    if action=='unlink':
        check(not m['unlinked_at'],409)
        run('update couples set unlinked_at=?,purge_after_at=? where id=?',t,t+2592000,c)
        run('update couple_members set undo=0,monitoring_consent_at=null where couple_id=?',c)
    elif action=='restore':
        check(m['unlinked_at'] and m['purge_after_at']>t,409)
        run('update couple_members set undo=1 where user_id=?',u)
        if not one('select 1 from couple_members where couple_id=? and undo=0',c):
            run('update couples set unlinked_at=null,purge_after_at=null where id=?',c)
    elif action=='consent':
        check(not m['unlinked_at'],409)
        run('update couple_members set monitoring_consent_at=? where user_id=?',t if d['enabled'] is True else None,u)
    else: raise HTTPException(404)
    return membership(u)
