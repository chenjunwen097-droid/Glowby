# 冲突语音节点接入说明（语音冲突检测 + 呼吸灯效引导）

本文档描述 `firmware/` 与 `apps/api`、`apps/mobile` 之间的接线方式，以及如何在本机验证。
设计边界见 `docs/adr/0006-conflict-voice-hardware-bridge.md`。

## 1. 拓扑

```text
ESP32-S3 冲突语音节点 (firmware/)
   │  MQTT  pet/{couple_id}/{slot}/conflict/{event,cmd,state}
   ▼
Mosquitto（外部提供，局域网/演示）
   ▲
   │  paho-mqtt（可选依赖，延迟导入）
TimeMate 后端 apps/api/app/doll_bridge.py
   ├─ 入站 event  → 校验（仅 7 个元数据字段）/去重 → device_tentative_alerts
   │                → emit_user(绑定者, 'device.tentative_alert')   [仅本人]
   ├─ 入站 state  → 更新 doll_bindings.online/breathing
   │                → emit_user(绑定者, 'device.state')             [仅本人]
   └─ 出站 cmd    ← POST /api/v1/doll/breathing → pet/{c}/{A,B}/conflict/cmd
                    POST /api/v1/doll/recording → pet/{c}/{本人 slot}/conflict/cmd
   │
   ├─ 既有 couple 通道 /api/v1/messages/live/{couple_id}
   └─ 新增 user 通道   /api/v1/users/live/{user_id}   （仅 device.*）
   ▲
Expo 移动端 DeviceProvider（订阅 device.state / device.tentative_alert）
   ├─ 暂停控制（呼吸引导）：POST doll/breathing，等待设备回显，2 s 超时「未送达」
   └─ DeviceAlertBanner：仅本人可见的中性提醒（不进入冲突浮窗）
```

## 2. REST / WS 接口

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| POST | `/api/v1/doll/bind` | `{device_id, device_label}`；label 必须可解析为 A/B（`A`/`B`/`doll-a`/`conflict-node-a`/`玩偶A` 等），同 slot 重新绑定会替换旧持有者 |
| GET | `/api/v1/doll/device` | 返回本人绑定与在线/呼吸状态；未绑定返回 `{binding:null}` |
| POST | `/api/v1/doll/breathing` | `{active: bool}`；向本 couple 的 A/B 两个 slot 发布 breathing 命令，返回 `{active, published:[topic...]}` |
| POST | `/api/v1/doll/recording` | `{active: bool}`；只向本人 slot 发布 recording 命令；未绑定返回 409 |
| GET | `/api/v1/doll/conflict-alerts` | 本人未忽略的设备预警（元数据，无音频、无 confidence 展示约束） |
| POST | `/api/v1/doll/conflict-alerts/{id}/dismiss` | 只能忽略自己的预警，伴侣调用返回 404 |
| WS | `/api/v1/users/live/{user_id}` | user 级实时通道；仅 `sub==user_id` 可连；帧格式与 couple 通道一致 `{seq,type,data}` |

`POST /api/v1/doll/light` 的 state 枚举已与移动端对齐为 8 态：
`home/out/presleep/sleep/miss/lost/idle/dnd`。

## 3. 后端配置

默认关闭，不影响现有部署与测试。启用：

```bash
TIMEMATE_DOLL_MQTT_ENABLED=1
TIMEMATE_DOLL_MQTT_HOST=<broker 地址>
TIMEMATE_DOLL_MQTT_PORT=1883
TIMEMATE_DOLL_MQTT_TLS=0
TIMEMATE_DOLL_MQTT_USERNAME=
TIMEMATE_DOLL_MQTT_PASSWORD=
TIMEMATE_DOLL_MQTT_CLIENT_ID=timemate-api-doll
TIMEMATE_DOLL_MQTT_KEEPALIVE=60
```

- `paho-mqtt` 仅在启用时导入；未安装或 broker 初始化失败时桥降级为 no-op（日志记录，API 正常启动）。
- 订阅 `pet/+/+/conflict/event` 与 `pet/+/+/conflict/state`（若设置了 `TIMEMATE_DOLL_MQTT_PAIR_ID`
  则只订阅该 pair）。
- 设备端 `CONFLICT_PAIR_ID` 必须填 TimeMate 的 `couple_id`，`CONFLICT_SLOT` 填绑定后的 A/B。

## 4. 数据库变更

- `doll_bindings` 新增列：`device_label, slot, online, breathing, dnd, last_seen_at, bound_at`；
  唯一索引 `(user_id)`、`(couple_id, slot)`。
- 新表 `device_tentative_alerts(id, couple_id, user_id, device_id, slot, event_id unique,
  occurred_at, duration_ms, confidence, created_at, dismissed_at)`；**不存音频/转写**。
- SQLite：`apps/api/app/0003.sql` + `db.py` 启动时自动升级；PostgreSQL：`alembic` 迁移 `0004`。

## 5. 隐私与安全边界

- 设备预警（tentative）只走 user 级通道、只发给绑定者；不写 couple 事件、不触发冲突浮窗与调解室（ADR-0005 证据门控）。
- 桥接层白名单校验事件字段，额外键（audio/pcm/transcript/media）一律拒绝；`event_id` 去重。
- 录音命令只发本人 slot；音频不经过后端、不上传。
- 当前演示 Broker 为明文 1883 无认证；上公网前需 TLS + 账号/ACL（按 `pet/{pair}/{slot}/...` 限制）。

## 6. 本机验证

```bash
# 后端全量单测（含新增桥接/权限隔离用例，不依赖 broker）
cd apps/api
python -m unittest discover -s tests -p "test_*.py"

# 移动端
cd apps/mobile
npm test
npm run typecheck

# 固件主机测试与构建
cd firmware/test && bash run.sh && bash run_sentinel.sh
cd .. && pio run
```

新增用例重点：

- `apps/api/tests/test_doll_bridge.py`：topic/payload 纯映射；含 audio 键的事件被拒；tentative 只有绑定者收到、伴侣通道为空；重复 eventId 去重；只能忽略自己的预警；state 更新绑定与回显；`/users/live/{user_id}` 鉴权。
- `apps/mobile/tests/device.test.ts`：暂停控制 2 s 超时/未送达/断线放弃；预警状态机去重、上限、丢弃 confidence（非打分）。

## 7. 尚未包含

- 确认后的双人共享冲突 episode（邀请/接受/各自本地录音同意）；
- 冲突节点的守夜 `dnd` 命令（固件契约当前仅 `breathing`/`recording`）；
- 移动端真实 WSS 客户端（`GlobalRealtimeProvider` 默认仍是 Mock realtime）；
- `SentinelDetector` 启用与阈值标定（`main.cpp` 仍用 `ConflictDetector`）；
- Broker TLS/ACL 与真机烧录验证。
