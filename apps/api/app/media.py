import os

from .accounts import HTTPException, check, identity, limit, membership, now, uid
from .db import db, one, rows, run, session

BUCKET = "timemate"
ALLOWED = {"image":{"jpg","jpeg","png","webp"}, "voice":{"m4a"},
           "capsule":{"m4a"}, "video":{"mp4"}, "file":{"pdf","txt","docx"}}


def client(public=False):
    import boto3
    from botocore.config import Config
    endpoint = os.environ["S3_PUBLIC_ENDPOINT" if public else "S3_ENDPOINT"]
    return boto3.client("s3",endpoint_url=endpoint,region_name="us-east-1",
                        config=Config(signature_version="s3v4",s3={"addressing_style":"path"},
                                      connect_timeout=3,read_timeout=8,retries={"max_attempts":1}))


def storage(fn):
    try:
        return fn()
    except HTTPException:
        raise
    except Exception as exc:
        code = getattr(exc,"response",{}).get("ResponseMetadata",{}).get("HTTPStatusCode")
        raise HTTPException(422 if code==404 else 503,"Media unavailable") from None


def presign(c,u,d):
    limit("media:"+u,120)
    if "message_id" in d or "wall_slot_index" in d or "status_card_id" in d:
        if "message_id" in d:
            row=one("""select content as object_key from messages where couple_id=? and id=?
                and message_type in ('image','video','file','voice') and recalled_at is null
                and delivered_at is not null and delivered_at<=?""",c,d['message_id'],now())
            if row is None:
                # Capsule original voice: sender anytime, recipient only
                # after delivery + opening (sealed audio stays stripped).
                row=one("""select capsule_audio_object_key as object_key from messages
                    where couple_id=? and id=? and message_type='capsule'
                    and capsule_audio_object_key is not null and recalled_at is null
                    and (sender_id=? or (delivered_at is not null and delivered_at<=?
                                         and capsule_opened_at is not null))""",
                        c,d['message_id'],u,now())
        elif "status_card_id" in d:
            row=one("""select photo_object_key as object_key from status_cards
                where couple_id=? and id=? and photo_object_key is not null
                and removed_at is null""",c,d["status_card_id"])
        else:
            row=one("select photo_object_key as object_key from room_darkroom_prints where couple_id=? and wall_slot_index=?",c,d["wall_slot_index"])
        key=check(row,404)["object_key"]
        check(one("select 1 from uploads where pair_id=? and object_key=? and verified=1",c,key),404)
        return lambda: storage(lambda: dict(url=client(True).generate_presigned_url(
            'get_object',Params=dict(Bucket=BUCKET,Key=key),ExpiresIn=120)))
    kind=d["kind"]
    ext=d["filename"].split(".")[-1].lower()
    check(ext in ALLOWED.get(kind,()) and type(d["size"]) is int and
          0<d["size"]<=1048576*{"video":50,"file":20}.get(kind,10))
    if kind in ("voice","video","capsule"):
        check(0<d["duration"]<=60)
    check(os.getenv("S3_PUBLIC_ENDPOINT"),503)
    key=f"{c}/{u}/{kind}/{uid()}.{ext}"
    run("insert into uploads values(?,?,?,?,?,0)",key,u,c,d["size"],now()+900)
    params=dict(Bucket=BUCKET,Key="pending/"+key,ContentLength=d["size"])
    return lambda: storage(lambda: dict(object_key=key,url=client(True).generate_presigned_url(
        "put_object",Params=params,ExpiresIn=300)))


def promote(key,size):
    s3=client()
    source=dict(Bucket=BUCKET,Key="pending/"+key)
    info=s3.head_object(**source)
    check(info["ContentLength"]==size,422,"Upload size mismatch")
    prefix=s3.get_object(**source,IfMatch=info["ETag"],Range="bytes=0-31")["Body"].read()
    ext=key.rsplit(".",1)[1]
    magic={"jpg":b"\xff\xd8\xff","jpeg":b"\xff\xd8\xff","png":b"\x89PNG\r\n\x1a\n",
           "pdf":b"%PDF-","docx":b"PK\x03\x04"}
    if ext in magic: check(prefix.startswith(magic[ext]),422)
    if ext in ("mp4","m4a"): check(prefix[4:8]==b"ftyp",422)
    if ext=="webp": check(prefix[:4]==b"RIFF" and prefix[8:12]==b"WEBP",422)
    if ext=="txt": check(b"\x00" not in prefix and not prefix.startswith(b"MZ"),422)
    s3.copy_object(Bucket=BUCKET,Key=key,CopySource=source,CopySourceIfMatch=info["ETag"],
                   MetadataDirective="REPLACE",ContentType="application/octet-stream")


def verify(headers,key):
    with session():
        u=identity(headers)
        m=membership(u)
        if key.startswith(f"avatar-{u}/"):
            m=dict(id="avatar-"+u,unlinked_at=None)
        check(m,403)
        check(not m["unlinked_at"],423)
        row=check(one("select * from uploads where object_key=? and owner_id=? and pair_id=?",key,u,m["id"]),422)
        if row["verified"]: return
        check(row["expires_at"]>now(),410)
    storage(lambda: promote(key,row["bytes_expected"]))


def confirm(c,u,key):
    check(run("""update uploads set verified=1 where object_key=? and owner_id=? and pair_id=?
              and (verified=1 or expires_at>?)""",key,u,c,now()).rowcount,422)


def avatar_download(u,m,d):
    target=d.get('user_id',u)
    if target!=u:
        check(m and one("select 1 from couple_members where couple_id=? and user_id=?",m["id"],target),403)
    limit("media:"+u,120)
    row=check(one("select avatar_key from users where id=? and avatar_key is not null",target),404)
    return lambda: storage(lambda:dict(url=client(True).generate_presigned_url(
        "get_object",Params=dict(Bucket=BUCKET,Key=row["avatar_key"]),ExpiresIn=120)))


def cleanup():
    if not os.getenv("S3_ENDPOINT"): return
    with session(True):
        # Queue expired uploads durably. No S3 calls inside the transaction.
        batch=rows("""select object_key,verified from uploads where expires_at<=? and
             (verified=0 or (not exists(select 1 from couples where id=pair_id)
              and not exists(select 1 from users where avatar_key=object_key))) limit 100""",now())
        for row in batch:
            key=row["object_key"]
            run("insert into pending_cleanup values(?) on conflict do nothing",key)
            run("delete from uploads where object_key=?",key)
        pending=rows("select object_key from pending_cleanup limit 100")
        staged=rows("select object_key from uploads where verified=1 and expires_at>0 and expires_at<=? limit 100",now())
        db.commit()
    for row in staged:
        key=row["object_key"]
        storage(lambda: client().delete_object(Bucket=BUCKET,Key="pending/"+key))
        with session(True):
            run("update uploads set expires_at=0 where object_key=?",key)
            db.commit()
    for row in pending:
        key=row["object_key"]
        for name in (key,"pending/"+key):
            storage(lambda: client().delete_object(Bucket=BUCKET,Key=name))
        with session(True):
            run("delete from pending_cleanup where object_key=?",key)
            db.commit()
