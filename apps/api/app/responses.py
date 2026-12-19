from starlette.responses import JSONResponse


def error(status: int, detail: str) -> JSONResponse:
    return JSONResponse({"detail":detail},status_code=status)


def relationship(record: dict | None) -> dict | None:
    if record is None:
        return None
    fields=("couple_id","unlinked_at","purge_after_at","monitoring_consent_at",
            "partner_monitoring_consent_at","undo")
    return {name:record[name] for name in fields}
