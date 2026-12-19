# ADR 0006：冲突语音节点接入 —— 后端 MQTT 桥、单方预警与暂停控制

Status: accepted（2026-12-19）

## 背景

`firmware/` 新增 ESP32-S3 冲突语音节点：设备端做声学检测（响度抬升 + 噪声底门控 +
持续时长）与呼吸灯效引导（4 s 吸 / 6 s 呼），通过 MQTT 收发元数据事件、命令与状态。
此前 TimeMate 后端没有任何 MQTT 代码，手机端也只有 Mock realtime 通道。本 ADR 固定
接入时的边界，避免把设备预警误当成关系冲突判定。

## 决策

1. **桥接在 API 进程内，且默认关闭**。新增 `apps/api/app/doll_bridge.py`，沿用玩偶灯语桥的
   约束：`paho-mqtt` 延迟导入（可选依赖）、纯函数映射可脱离 broker 单测、发布失败 fail-open
   只记日志。通过 `TIMEMATE_DOLL_MQTT_ENABLED/HOST/PORT/...` 启用，Broker 不可用时 API 正常启动。
2. **话题根沿用 `pet/`**，与既有玩偶固件一致：`pet/{couple_id}/{slot}/conflict/{event,cmd,state}`。
   `pair` 即 `couple_id`，`slot` 为 `A`/`B`，绑定由 `POST /api/v1/doll/bind` 建立
   （`device_label` 必须能解析为 A/B，否则拒绝绑定，宁可不驱动也不点错设备）。
3. **设备预警单方可见（tentative alert）**。设备声学不识别语义，异地场景下误报等于指控：
   - 入站 `event` 只接受 7 个元数据字段，含 audio/pcm/transcript/media 等额外键直接拒绝；
   - 按 `event_id` 去重后写入 `device_tentative_alerts`（无音频列），
     只通过新增的 user 级通道 `/api/v1/users/live/{user_id}` 推送 `device.tentative_alert` 给绑定者本人；
   - **绝不**写入 couple 通道、绝不触发 `relationship.conflict_prompt`、绝不进入 `ConflictFloatingOverlay`；
   - 手机端 `DeviceAlertBanner` 使用中性文案，且状态机丢弃 `confidence`（ADR-0005 非打分）。
4. **呼吸引导由手机经后端下发，显示只跟随设备回显**。
   - `POST /api/v1/doll/breathing {"active":bool}` 向本 couple 已绑定的 A/B 两个 slot 发布
     `{"cmd":"breathing","active":bool}`（QoS1、非 retained）；
   - `POST /api/v1/doll/recording {"active":bool}` 只发本人 slot，用于本地录音期间抑制新事件；
   - 设备 `state`（retained）更新 `doll_bindings.online/breathing` 并推送 `device.state`；
     手机 `DeviceProvider` 的暂停控制等待该回显，2 s 未确认显示「未送达」，断线放弃不排队。
5. **修复既有灯语枚举漂移**：`POST /api/v1/doll/light` 接受的状态改为与移动端一致的 8 态
   `home/out/presleep/sleep/miss/lost/idle/dnd`。

## 未包含 / 后续

- 确认后的双人共享冲突 episode（邀请/接受/各自本地录音同意）与 `conflict.episodes` 表；
- 守夜 `dnd` 命令下发到冲突节点（当前节点契约只有 `breathing`/`recording`）；
- 移动端真实 WSS 客户端（`GlobalRealtimeProvider` 默认仍是 Mock，生产联调前需替换）；
- Broker TLS / 账号 ACL（当前演示为明文 1883）；
- `SentinelDetector` 接线与阈值标定（`main.cpp` 仍使用 `ConflictDetector`）。
