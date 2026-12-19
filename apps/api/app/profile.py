import hmac

from .accounts import check, digest, issue, limit, now, password, uid
from .db import one, rows, run
from .shared import visible

PREFERENCE_CATEGORIES = ("communication_preference", "emotional_trigger", "soothing_style")
PREFERENCE_MAX_COUNT = 15
PREFERENCE_MAX_LENGTH = 240
PREFERENCE_TTL_SECONDS = 60 * 86400
# Manual-preference boundary (F4② #61): jobs.sweep auto-extracts memories
# into the same table under a manual category too, distinguished only by
# confidence (manual 1.0, auto-extracted 0.5). Every preference read/write
# below filters on BOTH the manual categories and confidence so the
# preference endpoints can never list, edit or delete auto-extracted rows.
_MANUAL_PREFERENCE = (
    "category in ('communication_preference','emotional_trigger','soothing_style')"
    " and confidence>=1.0"
)


def _preference_row(row):
    return dict(id=row["id"], category=row["category"], summary=row["summary"],
                expires_at=row["expires_at"])


def _checked_preference_input(data):
    category = data.get("category")
    check(category in PREFERENCE_CATEGORIES, 422, "Invalid preference category")
    summary = data.get("summary")
    check(isinstance(summary, str), 422, "Invalid preference summary")
    summary = summary.strip()
    check(1 <= len(summary) <= PREFERENCE_MAX_LENGTH, 422, "Invalid preference summary")
    return category, summary


def preferences(u, path, data=None):
    """Private per-user communication preferences (user_private_memories).

    Personal data: available to any signed-in user, paired or not, and only
    ever visible to its owner. Rows the backend auto-extracts (jobs.sweep)
    share the same table, cap and 60-day TTL, but sit outside this
    endpoint's boundary (see _MANUAL_PREFERENCE): list/update/delete/clear
    only ever touch rows the user saved manually.
    """
    t = now()
    if path == "me/preferences" and data is None:
        return [_preference_row(r) for r in rows(
            f"""select id,category,summary,expires_at from user_private_memories
               where user_id=? and expires_at>? and {_MANUAL_PREFERENCE}
               order by expires_at desc,id""", u, t)]
    if path == "me/preferences" and data is not None:
        category, summary = _checked_preference_input(data)
        check(not one("select 1 from user_private_memories where user_id=? and summary=?",
                      u, summary), 409, "Preference already saved")
        live = one("""select count(*) as n from user_private_memories
                      where user_id=? and expires_at>?""", u, t)["n"]
        check(live < PREFERENCE_MAX_COUNT, 409, "Preference limit reached")
        pref_id = uid()
        run("insert into user_private_memories values(?,?,?,?,1.0,?)",
            pref_id, u, category, summary, t + PREFERENCE_TTL_SECONDS)
        return _preference_row(one(
            "select id,category,summary,expires_at from user_private_memories where id=?",
            pref_id))
    if path == "me/preferences/clear" and data is not None:
        cleared = run(
            f"delete from user_private_memories where user_id=? and {_MANUAL_PREFERENCE}",
            u).rowcount
        return {"cleared": cleared}
    parts = path.split("/")
    if len(parts) == 3 and data is not None:
        category, summary = _checked_preference_input(data)
        check(not one("""select 1 from user_private_memories
                         where user_id=? and summary=? and id<>?""",
                      u, summary, parts[2]), 409, "Preference already saved")
        check(run(f"""update user_private_memories set category=?,summary=?
                     where id=? and user_id=? and {_MANUAL_PREFERENCE}""",
                  category, summary, parts[2], u).rowcount, 404)
        return _preference_row(one(
            "select id,category,summary,expires_at from user_private_memories where id=?",
            parts[2]))
    if len(parts) == 4 and parts[3] == "delete" and data is not None:
        check(run(f"delete from user_private_memories where id=? and user_id=?"
                  f" and {_MANUAL_PREFERENCE}",
                  parts[2], u).rowcount, 404)
        return {"deleted": True}
    check(False, 404)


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


def relationship_evaluations(m):
    """Read-only stage evaluations for the caller's own couple (F3 #61).

    Unpaired (or unlinked/cooldown) callers honestly get an empty list
    instead of an error. Only discrete state + window + summary are
    exposed — never confidence/signals or any numeric score (ADR-0005).
    Note: the only writer today is the conflict-prompt path in
    shared.messages (state='conflict', no summary); the periodic
    stage-evaluation generation pipeline is not wired yet, so an empty
    list is the expected state for most couples.
    """
    if not m or m.get("unlinked_at"):
        return []
    return rows(
        """select id,state,rolling_summary as summary,
                  window_start_at,window_end_at,expires_at
           from relationship_evaluations
           where couple_id=? and expires_at>?
           order by window_end_at desc,id desc limit 30""",
        m["id"], now())
