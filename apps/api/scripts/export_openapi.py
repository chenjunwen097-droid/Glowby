"""导出 openapi.json。

当前 app 使用 catch-all 路由（Starlette Route + 手工 dispatch），
FastAPI 的 app.openapi() 只能导出空 paths。因此本脚本按 API.md
契约的路由表生成 OpenAPI 3.1 文档；接口增删时同步改这里与 API.md。
待路由改为显式 FastAPI 路由后，本脚本可退役为 app.openapi() 直出。
"""
import json
from pathlib import Path

# (method, path, summary, needs_auth)
ROUTES = [
    ("get", "/api/v1/health", "健康检查", False),
    ("get", "/api/v1/health/dependencies", "依赖探测 database/object_storage", False),
    ("post", "/api/v1/auth/register", "注册（发验证码）", False),
    ("post", "/api/v1/auth/verify", "邮箱验证码验证并登录", False),
    ("post", "/api/v1/auth/login", "登录", False),
    ("post", "/api/v1/auth/forgot", "忘记密码（发验证码）", False),
    ("post", "/api/v1/auth/reset", "凭验证码重置密码", False),
    ("post", "/api/v1/auth/refresh", "Refresh 轮换（并发第二次 409）", False),
    ("post", "/api/v1/auth/logout", "登出", False),
    ("get", "/api/v1/me", "本人资料与关系", True),
    ("post", "/api/v1/me", "修改资料", True),
    ("get", "/api/v1/me/export", "导出本人数据（limit/offset 分页）", True),
    ("post", "/api/v1/me/delete", "注销账号", True),
    ("post", "/api/v1/couples/invite", "生成 6 位邀请码", True),
    ("post", "/api/v1/couples/join", "凭邀请码配对", True),
    ("post", "/api/v1/couples/unlink", "解绑（30 天冷静期）", True),
    ("post", "/api/v1/couples/restore", "冷静期内恢复关系", True),
    ("post", "/api/v1/couples/consent", "沟通监测同意开关", True),
    ("get", "/api/v1/messages", "消息分页（limit/before）", True),
    ("post", "/api/v1/messages", "发消息/定时胶囊（Idempotency-Key）", True),
    ("get", "/api/v1/common-memories", "共同回忆（已拆胶囊）", True),
    ("post", "/api/v1/messages/{id}/read", "已读回执", True),
    ("post", "/api/v1/messages/{id}/open", "拆封胶囊", True),
    ("post", "/api/v1/messages/{id}/recall", "撤回消息", True),
    ("post", "/api/v1/messages/{id}/edit", "编辑消息", True),
    ("post", "/api/v1/messages/{id}/favorite", "收藏开关", True),
    ("post", "/api/v1/messages/{id}/archive", "归档开关（已拆胶囊）", True),
    ("post", "/api/v1/messages/{id}/feedback", "理解反馈", True),
    ("post", "/api/v1/media/presign", "媒体上传/下载预签名", True),
    ("post", "/api/v1/bilateral/invite", "双边调解邀请（24h 过期）", True),
    ("post", "/api/v1/bilateral/accept", "接受双边调解邀请", True),
    ("get", "/api/v1/bilateral/invitations", "双边邀请列表", True),
    ("post", "/api/v1/mamai/messages", "麦麦私聊", True),
    ("post", "/api/v1/mamai/messages/stream", "麦麦私聊 SSE", True),
    ("get", "/api/v1/mamai/messages", "麦麦私聊历史（仅本人）", True),
    ("post", "/api/v1/mamai/bilateral-relay", "双边调解草稿", True),
    ("get", "/api/v1/review", "矛盾复盘（需双方同意）", True),
    ("get", "/api/v1/status-cards", "状态卡", True),
    ("post", "/api/v1/status-cards", "写状态卡", True),
    ("get", "/api/v1/room", "沉浸房间状态", True),
    ("post", "/api/v1/room/lamp", "房间灯", True),
    ("post", "/api/v1/room/atmosphere", "房间氛围", True),
    ("post", "/api/v1/room/prints", "照片墙", True),
    ("post", "/api/v1/doll/light", "玩偶灯语状态", True),
]

ERROR = {"description": "错误", "content": {"application/json": {"schema": {
    "type": "object", "properties": {"detail": {"type": "string"}}}}}}
OK = {"description": "成功", "content": {"application/json": {"schema": {"type": "object"}}}}


def build() -> dict:
    paths: dict = {}
    for method, path, summary, auth in ROUTES:
        op = {"summary": summary, "responses": {"200": OK, "default": ERROR}}
        if auth:
            op["security"] = [{"bearerAuth": []}]
        if "{id}" in path:
            op["parameters"] = [{"name": "id", "in": "path", "required": True,
                                 "schema": {"type": "string"}}]
        if method == "post":
            op["requestBody"] = {"content": {"application/json": {
                "schema": {"type": "object"}}}}
        paths.setdefault(path, {})[method] = op
    return {
        "openapi": "3.1.0",
        "info": {"title": "TimeMate API", "version": "0.1.0",
                 "description": "字段细节见 API.md；WebSocket 见 API.md（messages/room live）。"
                                "时间为 UTC Unix 整秒，错误体 {detail}。"},
        "paths": paths,
        "components": {"securitySchemes": {"bearerAuth": {
            "type": "http", "scheme": "bearer"}}},
    }


if __name__ == "__main__":
    out = Path(__file__).resolve().parents[1] / "openapi.json"
    out.write_text(json.dumps(build(), ensure_ascii=False, indent=2) + "\n")
    print(f"wrote {out} ({len(ROUTES)} operations)")
