# 来源与授权（Third-Party Notices）

Glowby 本体以 Apache License 2.0 开源（见 [LICENSE](LICENSE)）。以下列明主要第三方开源组件、模型服务、数据/素材来源与 AI 工具使用情况。

## 开源组件

### 移动端（`apps/mobile/package.json`）

| 组件 | 用途 | 许可证 |
| --- | --- | --- |
| React / React Native | UI 框架 | MIT |
| Expo（含 expo-router、expo-audio、expo-camera 等官方模块） | 跨平台运行时与原生能力 | MIT |
| three.js | 沉浸房间 3D 渲染 | MIT |
| lucide-react-native | 图标 | ISC |
| react-native-reanimated / gesture-handler / safe-area-context / svg / webview / keyboard-controller / worklets | 动效、手势与原生组件 | MIT |
| Jest / jest-expo、TypeScript、cross-env | 开发与测试（devDependencies） | MIT |

### 后端（`apps/api/pyproject.toml`）

| 组件 | 用途 | 许可证 |
| --- | --- | --- |
| FastAPI | Web 框架 | MIT |
| Uvicorn | ASGI 服务器 | BSD-3-Clause |
| HTTPX | HTTP 客户端 | BSD-3-Clause |
| Alembic | 数据库迁移 | MIT |
| boto3 | S3 对象存储客户端 | Apache-2.0 |
| psycopg | PostgreSQL 驱动 | LGPL-3.0（库形式引用，未修改源码） |
| paho-mqtt | 硬件桥 MQTT 客户端 | EPL-2.0 / EDL-1.0 双许可（库形式引用） |
| pytest / Ruff | 开发与测试 | MIT |

### 固件（`firmware/`）

| 组件 | 用途 | 许可证 |
| --- | --- | --- |
| Adafruit NeoPixel（vendored 于 `firmware/lib/`，保留其 COPYING 文件） | WS2812 灯阵驱动 | LGPL-3.0 |
| Arduino-ESP32 / ESP-IDF（PlatformIO 构建时拉取） | ESP32-S3 运行时 | LGPL-2.1 / Apache-2.0 |

### 兼容性结论

主要依赖为 MIT / Apache-2.0 / BSD / ISC 宽松许可，与本项目 Apache-2.0 分发兼容。例外项 psycopg、Adafruit NeoPixel（LGPL-3.0）与 paho-mqtt（EPL-2.0/EDL-1.0）均以未修改的库形式引用：LGPL 库的动态链接/库引用不要求本项目代码改用 LGPL，EPL 组件按其双许可中的 EDL-1.0（BSD 风格）使用。分发时保留各组件的版权与许可声明即可。

## 模型与外部服务

| 服务 | 用途 | 说明 |
| --- | --- | --- |
| DeepSeek | 麦麦对话、调解、复盘的大语言模型 | 通过官方 API 调用，需自备 API Key |
| 智谱 GLM / GLM-ASR | 模型兜底与语音转文字 | 通过官方 API 调用，需自备 API Key |
| 极光推送 JPush | Android 离线推送 | 需自备 AppKey/Master Secret，留空即关闭 |
| 阿里云邮件推送（SMTP） | 注册验证码等事务邮件 | 任意 SMTP 服务可替代 |

模型输出仅在运行时经 API 获取，仓库不包含任何模型权重。

## 数据与素材

- 亲密关系理论知识库（`apps/api/knowledge/`，60 张 Markdown 知识卡）：团队自备整理的结构化卡片（理论/咨询实战/影视各 20），供可选 RAG 检索。
- 沉浸房间 3D 模型（`apps/mobile/assets/room/immersive-room.glb`）与封面渲染图：使用 Sculta 无头建模管线与 AI 3D 工具制作、保 UV 减面后入库（见 `docs/adr/0004`）。
- 应用图标、麦麦头像、灯语爱心、心情图标、首页场景图（`apps/mobile/assets/`）：团队设计/AI 生图后人工筛选修整的自有资产。
- 仓库不包含真实用户数据、真实密钥或受限数据；配置示例全部为占位值。

## AI 工具使用情况

开发过程中使用了 AI 编程助手协作：包括代码实现、代码审查、测试补充、文档撰写与 3D/视觉资产生成辅助。产品规格、隐私边界、功能取舍与验收由团队成员决定；AI 生成代码经人工审查、自动化测试与 CI 后合入。麦麦的运行时智能来自上表所列模型 API，与开发期工具无关。
