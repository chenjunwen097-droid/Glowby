from starlette.responses import JSONResponse


def error(status: int, detail: str) -> JSONResponse:
    return JSONResponse({"detail":detail},status_code=status)


def relationship(record: dict | None) -> dict | None:
    if record is None:
        return None
    fields=("couple_id","unlinked_at","purge_after_at","monitoring_consent_at","undo")
    out={name:record[name] for name in fields}
    out["partner_monitoring_consent_at"]=record.get("partner_monitoring_consent_at")
    # Partner profile (#62): nickname/avatar no longer placeholder-only.
    # avatar_key needs media presign (download_avatar) for a URL.
    out["partner"]=None if record.get("partner_id") is None else {
        "id":record["partner_id"],"nickname":record.get("partner_nickname") or "",
        "avatar_key":record.get("partner_avatar_key"),
        "monitoring_consent_at":record.get("partner_monitoring_consent_at")}
    return out
