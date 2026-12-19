import hmac

from .accounts import check, digest, issue, limit, now, password
from .db import one, rows, run
from .shared import visible


def profile(u, data=None):
    if data is not None:
        for field in ("vocal_emotion_enabled","room_copresence_enabled"):
            if field in data:
                check(type(data[field]) is bool)
                run(f"update users set {field}=? where id=?",int(data[field]),u)
        if "nickname" in data:
            name=data["nickname"].strip()
            check(1<=len(name)<=48)
            run("update users set nickname=? where id=?",name,u)
        if "gender" in data:
            check(data["gender"] in (None,"female","male","other"),422)
            run("update users set gender=? where id=?",data["gender"],u)
        if "avatar_key" in data:
            key=data["avatar_key"]
            if key is not None:
                check(key.startswith(f"avatar-{u}/{u}/image/"))
                check(run("""update uploads set verified=1 where object_key=? and owner_id=?
                        and (verified=1 or expires_at>?)""",key,u,now()).rowcount,422)
            run("update users set avatar_key=? where id=?",key,u)
    return one("""select id,email,nickname,avatar_key,gender,vocal_emotion_enabled,
               room_copresence_enabled from users where id=?""",u)


def export(u,params=None):
    params=params or {}
    size=int(params.get("limit",100))
    offset=int(params.get("offset",0))
    check(1<=size<=500 and offset>=0)
    return dict(user=profile(u),limit=size,offset=offset,
                messages=[visible(m) for m in rows("select * from messages where sender_id=? order by created_at,id limit ? offset ?",u,size,offset)],
                private_chat=rows("select role,content,created_at,metadata_json from assistant_messages where user_id=? order by created_at,id limit ? offset ?",u,size,offset),
                preferences=rows("select category,summary,expires_at from user_private_memories where user_id=?",u),
                status=rows("select id,note,emotion,photo_object_key,created_at,expires_at,superseded_at,removed_at from status_cards where user_id=? order by created_at,id",u),
                media=rows("select object_key from uploads where owner_id=? and verified=1 order by object_key limit ? offset ?",u,size,offset))


def close_account(u,m,data):
    check(data.get("confirm")=="DELETE",400)
    check(not m,409,"Release the relationship or wait for cooldown before deleting")
    account=one("select email,password_hash from users where id=?",u)
    expected=account["password_hash"]
    limit("delete:"+u,5)
    check(hmac.compare_digest(password(data["password"],expected.split(":")[0]),expected),403)
    for table in ("refresh_tokens","couple_invitations","push_devices","assistant_messages",
                  "assistant_episodes","user_private_memories","mamai_traces","message_reads",
                  "message_deletions","understanding_feedbacks"):
        run(f"delete from {table} where user_id=?",u)
    run("delete from account_tokens where email=?",account["email"])
    run("delete from limits where bucket in (?,?)","email:"+account["email"],"login-account:"+digest(account["email"]))
    run("""update users set email=?,password_hash='',nickname='',avatar_key=null,avatar_url=null,
        gender=null,email_verified_at=null,deleted_at=?,version=version+1 where id=?""","deleted-"+u,now(),u)
    return {"deleted":True}


def change_password(u,data):
    """Current-password change (AUDIT-08): revokes every refresh family and
    bumps the token version, then issues a fresh session for this device."""
    account=one("select * from users where id=?",u)
    expected=account["password_hash"]
    limit("change-password:"+u,5)
    check(hmac.compare_digest(password(data["current_password"],expected.split(":")[0]),expected),403)
    run("update users set password_hash=?,version=version+1 where id=?",password(data["new_password"]),u)
    run("delete from refresh_tokens where user_id=?",u)
    return issue(one("select * from users where id=?",u))
