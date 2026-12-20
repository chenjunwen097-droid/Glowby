# Glowby

![Glowby 封面](docs/assets/glowby-cover.png)

**Glowby** 是一款面向异地恋情侣的情感陪伴与沟通协同应用（Android 首发），并预留 ESP32-S3 智能玩偶硬件扩展。它不做亲密度打分、不做在线/已读监控，而是用克制的光效、封存的信件和一位 AI 助手「麦麦（MaMai）」，帮两个人把话说得更温和、把想念传得更具体。

> 仓库原名 TimeMate，2026-12-20 更名为 Glowby；应用显示名、推送标题统一为 Glowby，Android 包名仍为 `com.timemate.app`。

### 设计理念：Calm Technology（平静技术）

Glowby 遵循 Calm Technology 原则：技术退到注意力边缘，只在真正需要时才轻轻进入中心。日常陪伴靠光而非通知——玩偶呼吸灯与灯语以氛围传达状态和想念，守夜时全黑静默、想念寄存；系统平时安静感知（双方授权后轻度感知情绪紧绷信号），只在识别到冲突苗头时才以非模态悬浮卡轻轻提醒，且永远可忽略；不做亲密度打分、不做在线/已读监控，选择权留给人。未来的家不是设备更多的家，而是更懂人的家。

## 功能说明（当前版本）

以下功能以当前 `main` 分支代码实际接线为准；未完成或默认关闭的项在文末「已知限制」中如实标注。

### 账号与配对

- 三档入口：访客本地演示（明确标注演示数据，不冒充真实同步）、已注册未配对单人使用、已配对双人功能。
- 邮箱注册 + 验证码验证、登录、忘记密码重置；刷新令牌轮换与复用检测。
- 6 位邀请码配对；解绑进入 30 天冷静期，期间可撤回恢复。

### 双人聊天

- WebSocket 实时消息：文字、语音、图片、视频、文件均走服务端真发送，伴侣端实时收到。
- 长按消息菜单：引用、复制（语音消息为「转文字」）、收藏到共同回忆、编辑（15 分钟窗口）、撤回（2 分钟窗口）；长按伴侣消息可「跟麦麦聊这句」，在麦麦浮层里围绕这句聊。
- 语音消息云端转文字（智谱 GLM-ASR），转写在服务端写锁外执行并有超时与段数上限。
- 双边调解室「麦麦温和表达」：发言先经麦麦私密提供温和改写候选，确认后同步进入主聊天时间线，不暴露输入/润色状态。

### 情感胶囊与状态卡片

- 情感胶囊：相当于一枚定时发送的胶囊，承载文字与可选原声（最长 60 秒，不强制录音），预览后封存，可立即寄出或定时寄出（3 天内）；不与玩偶联动。送达后仍需收件人主动拆封才可见内容，未拆封时正文、转写与音频地址由服务端剥离，收件人侧不可见。
- 已拆封胶囊满 7 天自动归档进「年轮册」；双向列表均从服务端拉取，能看到对方寄来的胶囊。
- 状态卡片：分享当下状态与照片，48 小时过期，历史进入共同回忆。

### 麦麦（MaMai）AI 助手

- 私密对话（SSE 流式）、发前润色、双边调解、矛盾复盘与相处档案。
- 沟通守护需双方同时授权才激活，任一方关闭即暂停；关系状态不输出数值分数或百分比。
- 矛盾复盘邀请态只展示邀请元信息，接受后才可见全文；复盘归档真实落库并可在共同回忆中查到；模板化建议明确标注为通用建议，不冒充本次分析。
- 安全事件（自伤/暴力信号）严格隔离在触发用户本人的麦麦会话内，不通知伴侣、不写记忆。
- 亲密关系理论知识库 60 张结构化知识卡（theory / counselor / film 各 20）在 `apps/api/knowledge/`，RAG 检索默认关闭（`ENABLE_RAG=0`），开启后供麦麦引用。

### 核心功能：矛盾情绪识别与双边沟通

- **矛盾情绪识别（两种采集方式，同一份理解）**：聊天框内，麦麦在双方明确授权后轻度感知文字与语音中的情绪紧绷信号（每 5 轮一次，不读私密吐槽、不回溯历史）；线下，智能玩偶通过环境声音静默识别冲突场景，识别到苗头才启动手机端采集所需音频，提取文字与语气情绪——最终进入系统的数据形态与 App 内采集完全一致，只是采集方式不同（玩偶 vs 麦麦/TA 聊天框）。链路：环境声音静默识别 → 触发手机采集 → 文字 + 语气情绪 → 麦麦提醒。
- **冲突悬浮提醒**：识别到冲突时，屏幕顶部滑下非模态悬浮卡「麦麦轻轻提醒」，不遮挡底部操作；可点「进入双边沟通」，也可点「先不用」、关闭或上滑忽略，忽略后同一评估不再重复打扰。安全事件与高风险状态严格过滤，永不进入该提醒。
- **双边沟通**：双方进入同一条沟通流，发言先经麦麦私密提供温和改写候选，确认后才同步给对方，不暴露输入与润色状态；从指责到表达需求。链路：冲突提醒 → 双边沟通 → 温和改写 → 矛盾复盘。
- **矛盾复盘与相处档案**：事后复盘陪双方看清误会源头（双视角需要与破冰起手句）；相处档案集中管理仅归属本人的沟通偏好、情绪触发点与安抚方式，并给出关系阶段评估小结，随时可改。

### 玩偶灯语与沉浸房间

- 软件玩偶灯语：状态光（在家/出门/睡前/睡了/失联/待配对/守夜）双向同步；「想念」是藕粉双脉事件而非状态，守夜时寄存；轻拍传暖只在本地散光，不发送想念。
- 3D 沉浸房间（three.js + WebView）：屋内环视、站点走近、五档氛围手动切换、共享照片墙（照片经服务端预签名上传）。
- 共同回忆：聚合状态卡、已拆封胶囊与收藏对话的时间流。

### 推送与硬件（可选）

- 极光推送七类：聊天、胶囊、状态卡、想念、矛盾复盘（中性文案）、相处档案、灯语变化；锁屏文案不带消息正文，在线或守夜时抑制，标题统一为 Glowby。
- ESP32-S3 固件（`firmware/`）：声学冲突检测 + 呼吸灯效引导 + 手写 MQTT 3.1.1 节点，经后端 MQTT 桥与 App 通信；桥默认关闭，事件只传元数据、不传音频。

## 目录结构

```text
Glowby/
├── apps/
│   ├── mobile/          # React Native + Expo 移动端（Android 首发，Web 仅供开发调试）
│   │   ├── app/         # Expo Router 页面（首页/探索/消息/我的/聊天/胶囊/房间/复盘…）
│   │   ├── src/         # 状态层、组件、麦麦、传输层
│   │   ├── assets/      # 图标、灯语爱心、心情图、沉浸房间 GLB 与封面
│   │   └── tests/       # Jest 单元测试
│   └── api/             # FastAPI 后端（Python 3.12）
│       ├── app/         # 账号/聊天/胶囊/复盘/推送/STT/硬件桥等模块
│       ├── alembic/     # 数据库迁移（单线 head）
│       ├── knowledge/   # 60 张亲密关系理论知识卡
│       └── tests/       # unittest 测试（含真实 PostgreSQL 迁移冒烟）
├── firmware/            # ESP32-S3 固件（PlatformIO，冲突语音节点）
├── infra/               # Docker Compose 编排与 .env.example 配置示例
├── docs/                # 架构决策记录（adr/）与硬件说明
├── spec.md              # 产品与技术规格书
├── GLOSSARY.md          # 领域词表
├── CHANGELOG.md         # 开发记录
└── THIRD_PARTY_NOTICES.md  # 来源与授权
```

## 运行与依赖

### 环境版本

| 组件 | 版本 |
| --- | --- |
| Node.js | 20+（移动端开发） |
| Expo SDK / React Native | SDK 58 / RN 0.88（React 19.3） |
| Python | 3.12 |
| PostgreSQL | 16 + pgvector 扩展 |
| MinIO | 对象存储（S3 兼容，存语音/图片等媒体） |
| Docker Compose | 后端一键编排（postgres / minio / migrate / api / jobs） |

### 后端（Docker Compose，推荐）

```bash
cp infra/.env.example infra/.env   # 按下方「配置示例」填必填项
cd infra
docker compose up -d --build       # 自动跑数据库迁移后启动 api 与 jobs
curl http://127.0.0.1:8001/api/v1/health
```

### 后端（本地 Python）

```bash
cd apps/api
python -m venv .venv && source .venv/bin/activate
pip install -e ".[dev]"
alembic upgrade head
python -m unittest discover -s tests   # 后端测试
uvicorn app.main:app --host 0.0.0.0 --port 8001 --workers 1
```

生产固定单 Worker：WebSocket 广播与定时胶囊投递在进程内运行（见 `docs/adr/0001`）。

### 移动端

```bash
cd apps/mobile
cp .env.example .env        # 设置 EXPO_PUBLIC_API_BASE_URL 指向你的后端
npm install
npm run typecheck           # TypeScript 检查
npm test                    # Jest 测试（TZ=Asia/Shanghai）
npm start                   # Expo 开发服务器
```

### 固件（可选）

```bash
cd firmware/test && bash run.sh   # 主机侧纯逻辑测试，无需硬件
pio run                           # 构建 ESP32-S3 固件（需 PlatformIO）
```

### 外部服务与降级行为

| 服务 | 用途 | 是否必需 | 缺失时降级 |
| --- | --- | --- | --- |
| DeepSeek | 麦麦对话/调解/复盘的大模型 | 麦麦功能必需 | 麦麦相关接口诚实报错，不编造回复 |
| 智谱 GLM / GLM-ASR | 模型兜底与语音转文字 | 转写必需 | 语音转文字失败并提示，语音本身可正常发送播放 |
| 极光推送 JPush | Android 离线推送 | 可选 | 推送静默关闭，App 内实时消息不受影响 |
| SMTP（阿里云邮件推送等） | 注册验证码/找回密码邮件 | 注册流程必需 | 无法发验证码；本地开发可用 `DEV_CODES` 模式调试 |
| MQTT Broker | 玩偶硬件桥 | 可选 | 桥保持关闭，软件灯语不受影响；启用但不可达时接口返回 degraded，不假报已发布 |

## 配置示例

- 后端：[`infra/.env.example`](infra/.env.example)（复制为 `infra/.env` 后填写，`.env` 已被 gitignore，严禁提交真实密钥）
- 移动端：[`apps/mobile/.env.example`](apps/mobile/.env.example)（仅 `EXPO_PUBLIC_API_BASE_URL`，指向后端地址）

后端必填项：`POSTGRES_PASSWORD`、`MINIO_PASSWORD`、`JWT_SECRET`（生产环境会校验强度）。其余为可选服务密钥：`SMTP_*`（发信）、`DEEPSEEK_API_KEY` / `ZHIPU_API_KEY`（AI 与转写）、`JPUSH_*`（推送，留空即关闭）、`TIMEMATE_DOLL_MQTT_*`（硬件桥，默认关闭）、`ENABLE_RAG`（默认 0）。`DOLL_GUEST_DEBUG` 仅限本地调试，生产环境开启时服务拒绝启动。

## 开发记录

见 [CHANGELOG.md](CHANGELOG.md)：基于 Git 提交历史概括里程碑，并区分既有基础与近期新增工作。

## 来源与授权

- 本项目以 **Apache License 2.0** 开源，见 [LICENSE](LICENSE)。
- 主要开源组件、模型、素材来源与 AI 工具使用情况见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)。第三方依赖以 MIT / Apache-2.0 / BSD / ISC 为主；少数例外（psycopg 与 Adafruit NeoPixel 为 LGPL-3.0、paho-mqtt 为 EPL-2.0/EDL-1.0 双许可）以库形式引用、不修改其源码，与 Apache-2.0 分发兼容，细节见该文件。
- AI 工具使用：开发协作使用 DeepSeek、Codex、Antigravity、Muse；视觉素材由 Google Flow、Seedream 生成候选图并以 Figma 做设计排版；3D 资产由 Tripo、腾讯混元生成基础模型后人工修整。产品设计、审查与验收由团队成员负责；麦麦运行时的模型服务（DeepSeek / 智谱 GLM API）与开发期工具为两回事，详见该文件。

## 已知限制

- 消息「删除」暂无服务端接口，当前为本机隐藏（对方仍可见，刷新后可能恢复），提示文案已如实说明。
- 「跟麦麦聊这句」的锚点消息暂未随发送传给后端，浮层内显示引用上下文，发送内容由用户自述。
- 硬件桥与实体玩偶联调未作为 V1 发布依赖：桥默认关闭，固件可独立构建与主机测试，整机联调仍在推进。
- iOS 仅保持代码兼容，未配置 APNs 与 App Store 发布流程；Web 端仅用于开发调试。
- RAG 知识检索默认关闭；自动提取的个人沟通偏好可见性与删除入口仍在完善。

## 规格与决策文档

- [spec.md](spec.md)：产品与技术规格书
- [GLOSSARY.md](GLOSSARY.md)：领域词表
- [docs/adr/](docs/adr/)：架构决策记录
- [apps/api/README.md](apps/api/README.md)：后端开发手册
- [firmware/README.md](firmware/README.md)：固件说明
