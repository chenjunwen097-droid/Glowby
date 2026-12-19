# firmware/ — 冲突语音节点（conflict-voice node）

ESP32-S3 固件工程：**声学冲突检测** + **呼吸灯效引导** + 手写 MQTT 3.1.1 节点。
手机不直接连设备，命令与事件统一走 TimeMate 后端的 MQTT 桥
（`apps/api/app/doll_bridge.py`，见 `docs/hardware-conflict-voice.md`）。

## 1. 目录结构

```text
firmware/
├── platformio.ini              env esp32-s3-devkitc-1（Arduino framework，8MB 分区）
├── include/
│   └── config.example.h        WiFi / broker / PAIR_ID / SLOT / DEVICE_ID 模板
├── lib/Adafruit_NeoPixel/      本地 vendored 库（离线可构建）
├── src/
│   ├── core/
│   │   ├── pins.h              LED / 静音键 / I2S 引脚单一真相源
│   │   └── rgb.h
│   ├── drivers/
│   │   ├── i2s_capture.h / i2s_capture_esp32.cpp   I2S 立体声采集
│   │   └── ws2812_panel.h / .cpp                   5×5 灯阵输出
│   ├── features/
│   │   ├── conflict_monitor/
│   │   │   ├── pcm_features.*          PCM 选声道 → 单声道
│   │   │   ├── feature_frontend.*      16 kHz → 50 ms 帧特征（rmsDb/speech/…）
│   │   │   ├── conflict_detector.*     当前接线：响度抬升 + 噪声底门控 + 持续 ≥3 s
│   │   │   └── sentinel_detector.*     已实现未接线：加语音性门（2–8 Hz 调制/音节峰）
│   │   ├── breathing_guidance/
│   │   │   ├── config.h                4 s 吸 / 6 s 呼、峰值亮度、capMs（60 s 短测 / 180 s 目标）
│   │   │   ├── session.*               会话状态机（start/stop/onConflict/onMute/poll）
│   │   │   ├── policy.*                优先级 Error > Off(mute) > Conflict > Breathing > Cooldown > Listening
│   │   │   └── render.*                5×5 暖琥珀呼吸渲染
│   │   ├── node_link/
│   │   │   ├── contract.*              topic / event / cmd / state 契约（与 schema 对齐）
│   │   │   ├── mqtt_codec.*            手写 MQTT 3.1.1 编解码
│   │   │   ├── mqtt_node.*             WiFi + MQTT 节点（retained state / LWT / 订阅 cmd）
│   │   │   └── event_buffer.*          事件去重/缓冲
│   │   └── status_led/                 冲突/冷却/监听等非呼吸灯态
│   └── main.cpp                采集 → 特征 → 检测 → 灯效/呼吸/MQTT 主循环
└── test/                       主机侧纯逻辑测试（g++，无需硬件）
```

## 2. MQTT 契约

话题根与 TimeMate 现有玩偶固件一致，使用 `pet/`：

| 方向 | Topic | Payload | QoS / retain |
| --- | --- | --- | --- |
| 设备 → 后端 | `pet/{pair}/{slot}/conflict/event` | `{"eventId","pairId","slot","timestamp","stage":"detected","confidence","durationMs"}` | QoS1 / 否 |
| 后端 → 设备 | `pet/{pair}/{slot}/conflict/cmd` | `{"cmd":"breathing"\|"recording","active":bool}` | QoS1 / 否 |
| 设备 → 后端 | `pet/{pair}/{slot}/conflict/state` | `{"status":"online"\|"offline","breathing":bool}` | QoS1 / 是 |

- `pair` 必须等于 TimeMate 的 `couple_id`，`slot` 为 `A` 或 `B`，与 `doll_bindings` 一致。
- 事件**只允许元数据**：`additionalProperties:false`，任何 audio/pcm/transcript/media 键都会被后端桥拒绝。
- 离线期间事件即丢（不排队）；`state` 保留在 broker，LWT 为 `{"status":"offline","breathing":false}`。
- 命令语义：
  - `recording=true`：本机正在本地录音，设备抑制新冲突事件（检测/呼吸不变）。
  - `breathing=true/false`：幂等设置呼吸引导灯效；冲突事件会清掉当前会话，需重新 `active=true`。
  - 静音（GPIO0 按住）是最高优先级硬中断：停采集、清呼吸、忽略且不缓存命令、松开不自动恢复。

契约 schema 见本工作区 `contract/conflict-*.schema.json`（与 `src/features/node_link/contract.*`、
`test/test_mqtt_contract.cpp` golden 一致）。

## 3. 构建与测试

```bash
# 主机测试（不需要硬件，g++ / Git Bash）
cd firmware/test && bash run.sh            # 6 个套件
cd firmware/test && bash run_sentinel.sh   # 未接线哨兵检测器的独立测试

# 固件构建
pio run                                    # env: esp32-s3-devkitc-1

# 烧录（需接板并按 AGENTS.md 逐项确认）
cp include/config.example.h include/config.h   # 填写 WiFi / broker / PAIR_ID / SLOT / DEVICE_ID
pio run -t upload --upload-port COMx
```

`include/config.h` 已 gitignore；缺失时固件进入串口自检 / 仅检测模式（MQTT 关闭）。

## 4. 与后端的对应关系

- 命令入口：`POST /api/v1/doll/breathing`（向 A/B 两个 slot 下发）、`POST /api/v1/doll/recording`（仅本人 slot）。
- 事件入口：后端桥校验后写 `device_tentative_alerts`，只向绑定者本人推送 `device.tentative_alert`
  （`/api/v1/users/live/{user_id}`），**不广播给伴侣、不进入冲突浮窗**（ADR-0005 证据门控）。
- 状态回显：`conflict/state` 更新 `doll_bindings.online/breathing` 并推送 `device.state`，手机暂停键只跟随回显。
- 启用桥接需要 `TIMEMATE_DOLL_MQTT_*` 环境变量，默认关闭且 `paho-mqtt` 为可选依赖。
