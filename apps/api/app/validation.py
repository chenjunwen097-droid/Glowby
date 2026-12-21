from starlette.exceptions import HTTPException


def check(value, status: int = 400, msg: str = "Invalid request"):
    if not value:
        raise HTTPException(status, msg)
    return value


def validate_request(data: dict) -> None:
    # No nested JSON is part of this API version.
    for field,value in data.items():
        if isinstance(value,(dict,list)):
            raise HTTPException(422,"Expected scalar fields")
        if isinstance(value,str) and ("\x00" in value or (len(value)>8192 and field!="audio_base64")):
            raise HTTPException(422,"Invalid text field")
        if field in ("code","email","password","idempotency_key","refresh_token",
                     "content","client_request_id","message_type","source","photo_object_key",
                     "nickname","atmosphere","note","reply_to_id","message_id","invitation_id",
                     "trigger_source","action","rating","target","anchor_message_id"):
            check(isinstance(value,str),422)
