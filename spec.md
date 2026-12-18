# TimeMate V1 软件架构与产品技术规格书（Greenfield Spec）

> **文档定位**：本规格书面向 **TimeMate** 全新空白代码库从 0 启动开发，沉淀了异地亲密关系产品在交互体验、实时通信、3D WebGL2 移动端渲染、AI 安全护栏（IPI 纵深防御）与单机容器化部署方面的工程规范。全案围绕 **「克制光效 + 隐私边界 + 真人沟通主导」** 三大原则设计，AI 助手定名为 **麦麦（MaMai）**，核心术语定义见 [GLOSSARY.md](file:///c:/Users/junwen/Desktop/timemate-hack/GLOSSARY.md)。
>
> **相关架构决策（ADRs）**：
> - [ADR-0001：单 Worker 进程内实时通信与定时调度](file:///c:/Users/junwen/Desktop/timemate-hack/docs/adr/0001-single-worker-in-memory-realtime.md)
> - [ADR-0002：双边调解室实时同步伴侣主聊天流](file:///c:/Users/junwen/Desktop/timemate-hack/docs/adr/0002-bilateral-mediation-synced-to-main-chat.md)
> - [ADR-0003：高风险安全事件（Safety Event）严格单方旁路隔离](file:///c:/Users/junwen/Desktop/timemate-hack/docs/adr/0003-safety-event-strict-isolation.md)
> - [ADR-0004：Sculta 脚本硬装与 AI 3D 保 UV 减面融合管线](file:///c:/Users/junwen/Desktop/timemate-hack/docs/adr/0004-sculta-and-ai3d-uv-preserved-pipeline.md)
> - [ADR-0005：麦麦四重角色视角隔离、状态非打分与足够证据门控](file:///c:/Users/junwen/Desktop/timemate-hack/docs/adr/0005-mamai-role-modes-and-evidence-gate.md)

---

## 目录

1. [零、V1 发布范围、交付里程碑与外部参考资产](#零v1-发布范围交付里程碑与外部参考资产)
2. [一、3D 资产、视觉色彩契约与 UI 资产规格清单](#一3d-资产视觉色彩契约与-ui-资产规格清单)
3. [二、前端设计架构、页面功能排布、权限矩阵与输入栏状态机](#二前端设计架构页面功能排布权限矩阵与输入栏状态机)
4. [三、后端设计架构与 AI / 记忆 / IPI 安全链路](#三后端设计架构与-ai--记忆--ipi-安全链路)
5. [四、前后端连接方式与实时通信契约](#四前后端连接方式与实时通信契约)
6. [五、服务器、API 与基础设施从 0 部署规格](#五服务器api-与基础设施从-0-部署规格)
7. [六、工程避坑红线清单（开发期必检）](#六工程避坑红线清单开发期必检)

---

## 零、V1 发布范围、交付里程碑与外部参考资产

### 0.1 平台与硬件边界

- **目标发布平台**：V1 专注 **Android（`arm64-v8a` Release APK + JPush Android）** 首发打包与真机验收；代码层保持 iOS 兼容（暂不配置 APNs 与 App Store 发布流程）；Web 仅用于本地开发与无头浏览器 QA 调试，不作为生产发布端。
- **实体硬件边界**：V1 **纯软件先行**。后端保留 `doll_light` 8 态同步与 `DollMqttBridge` 扩展接口（Topic 统一为 `doll/{pair}/{slot}/...`），移动端保留玩偶灯语页面与 `/doll/connect` 预留入口，但 V1 不依赖实体 ESP32/MQTT 硬件配网联调。

### 0.2 分阶段工程里程碑（同一份 V1 Spec 指导）

| 里程碑 | 核心交付范围 | 验收标准 |
| :--- | :--- | :--- |
| **M1：核心双人陪伴闭环** | 访客演示沙盒、邮箱注册/验证/找回密码、6 位码配对与 30 天解绑冷静期、双人实时聊天（含图片/视频/文件/3 区语音）、情感胶囊（不强制录音 + 即时至 +3 天定时寄出 + 预览试拆封）、48h 状态卡、麦麦私聊（SSE + 简化 2 区语音转文字 + `MaMaiSheet` 大高抽屉）、双边调解室「麦麦温和表达」（同步主聊天流） | 两台 Android 真机完成注册、配对、WS 断线重连、实时文字/图片/语音消息、定时胶囊准点投递与脱敏拆封、麦麦对话与双边调解室温和转译同步全链路验证 |
| **M2：空间共鸣与深度守护** | 3D 沉浸房间（Sculta 硬装 + AI 3D 保 UV 高模 + 30 张共享照片墙 + 暗房冲印）、玩偶 8 态灯语与想念脉动、探索页共同回忆聚合、双授权沟通守护、全局顶部冲突悬浮窗、矛盾复盘 `/review`、相处档案 `/relationship-profile`、RAG 检索、IPI 六层防护、24 分片夜间记忆汇总与 `mamai_traces` | 完成 3D 房间 `2400K` 光影 QA 拼图盲审、30 张照片墙满额替换提示、冲突悬浮窗双端状态协同、Safety Event 单方旁路测试与离线 IPI ASR 评测 |

### 0.3 已接入参考资产与待交付成品清单

1. **Agent RAG 亲密关系理论知识库（已就绪）**：外部目录 `D:\Data\Downloads\TimeMate-亲密关系理论知识库\knowledge\`（含 `seeds/catalog.yaml` 与 **60 张结构化 Markdown 知识卡**：`20 theory` + `20 counselor` + `20 film`）。工程初始化时迁入 `apps/api/knowledge/` 供 `api-seed` 向量化导入。
2. **冲突识别与关系记忆参考架构（已就绪）**：外部目录 `D:\Data\Downloads\TimeMate-冲突识别与关系记忆设计\`（含 `ai/memory.py`、`consolidation.py`、`skills.py`、`monitoring/service.py` 与核心约束 ADR），已将其四重角色边界、足够证据门控、隐私隔离与 24 分片规则沉淀入本规格书第 3.3 节与 [ADR-0005](file:///c:/Users/junwen/Desktop/timemate-hack/docs/adr/0005-mamai-role-modes-and-evidence-gate.md)。
3. **语音情绪感知机制参考（已从专利 `CN 122676817 A` 提炼适配）**：已完成筛选沉淀——吸纳其「文本+声学跨模态对齐」「时序指数衰减风险加权」「干预响应度 $R$ 闭环评测」，并显式剔除不适配 TimeMate 隐私边界的「全天候室内环境监听」「跨家庭策略无授权迁移」。
4. **首页与麦麦核心视觉资产（已同步入库）**：已切图去底并验证写入 `apps/mobile/assets/home/`（`artifact-{doll,capsule}-{dark,light}.png`、`hero-scene-{dark,light}.png`）与 `apps/mobile/assets/images/`（`mamai-avatar.png`、`brand-cutout.png`、`mamai-multiview-ref.webp`）。
5. **待交付成品美术与工程配置**：正式 `immersive-room.glb`、12 个心情图标与 3 张光效 Alpha 贴图（开发期按第 1.4 节白盒占位管线跑通）、正式「欢迎胶囊」示例文案、Android 应用包名及本地 `.env.prod` 密钥。

---

## 一、3D 资产、视觉色彩契约与 UI 资产规格清单

所有前端静态与 3D 资源统一置于 `apps/mobile/assets/` 下按子目录归档。

### 1.1 3D 场景双轨管线（Sculta + AI 3D 保 UV 减面）与规格

为摆脱重型 Blender Cycles 流程并避免破坏高模 UV 产生黑斑（见 [ADR-0004](file:///c:/Users/junwen/Desktop/timemate-hack/docs/adr/0004-sculta-and-ai3d-uv-preserved-pipeline.md)），V1 采取 **「资产拆解 + 双轨生成 + 保 UV 合并」**：

1. **硬装建筑与几何道具 → `Sculta`（`wrong-nebula/sculta` CLI / MCP）**：
   - 负责生成墙面、深胡桃木地板、屋顶木梁、北向高窗框与磨砂气窗、玄关房门、书桌、书架、圆茶几、照片墙多排麻绳挂点骨架，以及可动画部件（黑胶唱机底座/转盘/唱臂轴心、35mm 胶片暗盒）。
   - 脚本直接锁定节点命名前缀并导出 `.glb`，确保 AI Agent 可纯文本/MCP 精确维护位置、净空与穿模检查。
2. **有机织物与英雄角色资产 → `Tripo / 混元 Hunyuan3D` + 保 UV 减面**：
   - 负责生成布艺沙发 + 粗针织搭毯 + 亚麻抱枕、多层暖调床品（燕麦被面 + 深炭灰床尾毯 + 陶土腰枕）、熟睡小猫、麦麦摆件等有机曲面高模。
   - **强制规范**：**严禁删除原模型 UV 后使用 `Smart UV Project` 重烘**；必须使用 `@gltf-transform/cli simplify --ratio <target> --error 0.005` 执行基于 `meshoptimizer` 的**保 UV 减面**，并将贴图无损缩放为 `≤ 1024×1024 WebP`。

| 资产类型 | 建议路径与格式 | 尺寸 / 性能预算 | 节点命名与交互规范 |
| :--- | :--- | :--- | :--- |
| **沉浸房间主模型** | `assets/room/immersive-room.glb`（glTF 2.0 Binary） | 体积 `≤ 10 MB`；总纹理显存预算 `≤ 200 MiB`（含 30 张照片墙增量 `< 30 MiB`） | Three.js Y-up（`x`=东, `y`=上, `z`=南）。包含射线拾取节点：<br>• `Hero_GooseneckLamp*` / `Lamp_GlowingBulbCore*` → 书桌暖灯（触碰传暖）<br>• `Hero_FilmCanister*` → 胶片暗盒（拉起暗房冲印）<br>• `PolaroidPhoto_01..30` / `Socket_Wall_Clip_01..30` / `Darkroom_*` → **30 张双人共享照片墙**（多排麻绳挂点，点击翻转看背面手记）<br>• `Hero_MaMai*` → 书架麦麦摆件（跳转麦麦对话）<br>• `WinGlass*` / `WinFrame_*` / `Hero_VinylPlayer*` → 窗户与唱片机（昼夜氛围切换）<br>• `Door_*` → 玄关房门（退出房间） |
| **窗外光学景深双层夜景图** | `assets/room/tex_window_trees_dof_rgba.webp`<br>`assets/room/tex_window_sky_bokeh.webp` | 每张 `1024×1024 WebP`，合计 `~300 KB` | 按 `1.4m` 室内焦点 `f/2.2` 离线预渲染：近窗 `0.85m` 微弧面放夜树透明层（微幅风摆），`2.80m` 放城市暖灯散景与深靛蓝夜空（严禁放置锐利低模绿植或像素方块楼） |
| **房间预览封面** | `assets/room/room-overview-cover.webp` | `16:9` / `16:10`，`≤ 100 KB` | 探索页「沉浸房间」主卡封面 |
| **房间加载占位图（5 套氛围）** | `assets/room/backdrop-{morning_glow,sunny_afternoon,sunset_blush,warm_lamp,rainy_night}.webp` | 每张 `≤ 150 KB` | WebGL2/GLB 异步加载期间占位背景（避免首帧黑屏等待） |

**WebGL2 渲染管线与「2400K 深夜微醺庇护所」视觉契约**：
- 运行于 `expo/dom` WebView + Three.js，使用 `EffectComposer`（`RenderPass` + 选择性高阈值 `UnrealBloomPass` + `OutputPass`），portrait 竖屏视野 `FOV = 52°`，机位采用 **`3/4` 斜向建筑纵深构图**（同时交代两面墙转角与木梁纵深，禁止 90° 贴墙正拍）。
- **色彩配比（60-30-10 + 3%）**：60% 暗调基底（灰泥墙 `#2B2520`、胡桃木 `#2E1E13`/`#593E28`、阴影 `#140F0B`）；30% 温润织物（暖燕麦布艺沙发 `#AEA08E` + `Roughness 0.85–0.96` + `Sheen` 柔绒，**严禁皮质沙发**；燕麦被面 `#C8B092` + 深炭灰搭毯 `#3A3532` + 陶土腰枕 `#8D5438`）；10% `2400K` 暖光焦点（半透蜂蜜琥珀灯罩 Shader `#F59E2D`，**禁止不透明塑料感灯罩**）；`< 3%` 窗外冷靛蓝夜空反差 `#0B1324`。
- **去塑料感调光规则**：
  - 严禁设置高强度全局补光或天花板泛光（移除 `roomCeilingFillLight`、`HemisphereLight.intensity = 0.08`、`scene.environmentIntensity = 0.28`）；
  - `Selective Warm Bloom` 仅对高光核心生效（`luminanceThreshold = 0.82`, `intensity = 0.24`）；
  - 无 Blender Cycles 烘焙时，沙发/床/猫底部叠加 **Contact AO 接触阴影贴片**，并对房间静态局部光源采用 **「进房/切氛围时刷新 1 次的静态 `PCFSoftShadowMap`」**（平时关闭逐帧阴影计算）。
- **原生加载与生命周期**：Android WebView 受限直接 `fetch file://`，需实现**原生分片 Base64 Bridge**（单片 `786,432` 字符）通过 Expo FileSystem 拼装 `ArrayBuffer` 喂给 `GLTFLoader`；页面失焦或跳转聊天时**必须暂停渲染循环并通知后端离开房间**，卸载时完整 `dispose()`。

---

### 1.2 UI 静态图片、光效与字体资产规格

| 资产类别 | 建议路径与数量 | 格式与规格要求 | 用途说明 |
| :--- | :--- | :--- | :--- |
| **首页功能 3D 图标（4 张，已同步）** | `assets/home/artifact-{doll,capsule}-{dark,light}.png` | `512×512 PNG`，**RGBA 透明底**（外围软羽化去底，禁止纯黑/纯白实底，禁止依赖 `mix-blend-mode` 在 Web 端露方框） | 首页「现在就做」并排双入口：玩偶灯语、情感胶囊（深浅双套）；搭配径向呼吸光晕 |
| **首页 Hero 主视觉（2 张，已同步）** | `assets/home/hero-scene-{dark,light}.png` | RGBA 透明底 PNG（`640×465`，`~241 KB ≤ 350 KB`） | 首页顶部 L3 主卡右侧双玩偶与爱心视觉图 |
| **全局浅/深背景底纹（2 张）** | `assets/home/bg-{dark,light}.webp` | WebP，`≤ 20 KB/张` | `Screen` 组件可选丝绸氛围底图 |
| **光效 Alpha 贴图（3 张）** | `assets/doll/heart-feathered.png`<br>`assets/doll/glow-dot.png`<br>`assets/home/amber-glow-soft.png` | 预烘焙距离场 Alpha 通道单色（RGB 恒定白 `#FFFFFF`）PNG | 通过 `tintColor` 动态染 8 态灯色，实现无硬边锯齿的高平滑呼吸光团 |
| **情感心情图标（12 张）** | `assets/emotions/{joy,excited,missing,calm,expecting,cozy,tired,sad,heartbroken,anxious,angry,confused}.png` | `128×128` 透明底 PNG，`≤ 30 KB/张` | 对应：开心 / 兴奋 / 想念 / 平静 / 期待 / 惬意 / 疲惫 / 委屈 / 伤心 / 焦虑 / 生气 / 迷茫 |
| **角色与品牌图标（核心角色已同步）** | `assets/images/mamai-avatar.png`（透明底 `512×512`，已同步）<br>`assets/images/brand-cutout.png`（`512×512`，已同步）<br>`assets/images/mamai-multiview-ref.webp`（3D 建模参考，已同步）<br>`assets/icon.png`、`splash-icon.png`、`android-icon-*.png` | 透明底启动图标（避免启动页闪黑方框） | `MaMaiAvatar`（带框留白 85% / `frameless` 满尺寸）、TimeMate 双玩偶品牌徽标、3D `Hero_MaMai*` 建模多视角参考、`LaunchSplashOverlay` |
| **手写体字体（可选）** | `assets/fonts/Handwriting.ttf`（裁剪至 `≤ 1.5 MB`） | `.ttf` / `.otf` | 用于沉浸房间拍立得背面手记；需设 3 秒加载超时兜底，绝不因字体加载卡死启动屏 |

---

### 1.3 全局设计系统（Design Tokens & 分级玻璃规范）

1. **双模式主题 Token**：
   - **深色模式（深夜暖灯）**：底色梯度 `#160F09` → `#1D140C`，三颗非对称氛围光球（右上 `#4A331E`、中右 `#382515`、底部 `#805B37`）；文字主色 `#FFF9EE`、强调 `#F3D39C`、次要 `rgba(228,212,199,0.74)`。
   - **浅色模式（晨光暖白）**：底色梯度 `#FEEFDC` → `#FBF0E6`，三颗暖杏光球（右上 `#F9CFA0`、中左 `#FCE3C6`、右下 `#F0C79C`）；文字主色 `#260F00`、强调 `#B8742A`、次要 `#6E5E4E`。
   - **CTA 主按钮渐变**：深色 `['#F4C482', '#DFA45C', '#C5853E']`；浅色 `['#F9D4A7', '#F7C894', '#F1B46F']`，配顶部 1px 暖白内高光与暖金投影 `ctaBloom`。
2. **三级磨砂玻璃容器规范（`Surface L1 / L2 / L3`）**：
   - **Surface L1（静谧阅读/列表层）**：1px 纯色细描边 + 干净半透明底（深 `rgba(38,28,19,0.74)` / 浅 `rgba(255,249,242,0.76)`），**无角落光斑、无镜面框**。
   - **Surface L2（标准交互卡）**：外层 `View` 仅承载阴影（**严禁加 `overflow: 'hidden'`**），内层 135° `LinearGradient` 镜面描边，内容层加 `overflow: 'hidden'` + 左上角单向径向微光（深 `0.18` / 浅 `0.42`）。
   - **Surface L3（焦点仪式主卡）**：三段斜向渐变 `l3Gradient` + 强左上暖灯主光晕（深 `0.34` / 浅 `0.68`），用于首页 Hero 与探索沉浸房间主卡。
3. **玩偶灯语统一色表（深浅模式共用唯一真源）**：
   - `home`（在家）`#FFB067` | `out`（出门）`#6FCB9A` | `presleep`（睡前）`#7C9FD6` | `sleep`（入睡）`#FFB067`（心口余烬）| `miss`（想念）`#FF9AB0`（8 秒双脉事件）| `lost`（失联）`#585858` | `idle`（待配对）`#FFB067` | `dnd`（守夜）`#000000`（全黑轮廓）。
   - App 内所有灯点与大爱心共用**单一全局呼吸时钟**（周期 `4s`、下限 `0.15`、曲线 `u^2.2`）同相位闪烁。

### 1.4 开发期占位资产管线（无成品美术先跑通）

- 在正式 `.glb` 与切图到位前，仓库脚本通过 **Sculta** 自动生成一套带全套 `Hero_*` / `PolaroidPhoto_01..30` / `Door_*` 节点名称的**程序化白盒 `immersive-room.glb`**（含基础 `2400K` 点光源布局验证 Raycasting 与显存上限）；
- 静态图标与心情徽章采用脚本生成的 **RGBA 透明底矢量/占位 PNG**（严格遵循命名与尺寸规范），后续美术资产到位时直接覆盖文件即可无缝切换。

---

## 二、前端设计架构、页面功能排布、权限矩阵与输入栏状态机

### 2.1 技术选型与根层架构

- **核心技术栈**：React Native (Expo SDK 58+) + Expo Router (`typedRoutes`) + TypeScript + React Native Reanimated + Gesture Handler + `react-native-keyboard-controller` + `expo-audio` / `expo-camera` / `expo-image-picker` / `expo-video` / `expo-secure-store`。
- **根 Provider 挂载树**：
  `GestureHandlerRootView` → `SafeAreaProvider` → `AppKeyboardProvider` → `AuthProvider` → `PushProvider` → `ThemeProvider` → `DollProvider` → `CoupleProvider` → `GlobalRealtimeProvider`（全局单一实时信道）→ `ConflictFloatingOverlay`（全局顶部冲突悬浮窗）→ `RootNavigator(Stack)` + `LaunchSplashOverlay`。

### 2.2 三档权限与功能矩阵（访客 / 已注册未配对 / 已配对）

> **全局约束**：
> - 访客本地体验的所有数据均为**纯内存沙盒预览，不会保存，注册后也不会迁移**。
> - **优雅拦截原则**：任何未授权写入/联机能力（如访客点「麦麦记忆与偏好」「状态卡加照片」「胶囊语音转写」，或未配对用户点「房间暗房冲印」「状态卡加照片」）**严禁出现程序报错或静默失败**，必须统一弹出友好拦截引导卡（访客引导至登录页并带 `?next=` 回跳参数；未配对引导至配对页）。
> - **已彻底舍弃的功能**：不设「私密日记」与独立的「私密倾诉」模块（私密倾诉统一归并入「麦麦私聊」对话场景）。

| 功能模块 | 访客（冷启动直达，零后端写入） | 已注册未配对 | 已配对 |
| :--- | :--- | :--- | :--- |
| **首页浏览 / 深浅主题切换** | ✓ | ✓ | ✓ |
| **状态卡片（文字/心情）** | ● 本机演示发布，重启消失 | ● 本机演示，触发同步提示去配对 | ✓ 双向同步，48h 有效（每人限 1 张生效卡） |
| **状态卡片添加照片** | 引导登录弹窗（`?next=`） | 引导配对弹窗 | ✓ 随状态卡同步 |
| **玩偶灯语（选态/想念/守夜）** | ● 本机预览，TA 显示「失联」 | ● 本机预览降级 | ✓ 双向实时同步 |
| **连接玩偶绑定（`/doll/connect`）** | 引导登录弹窗 | ● 绑定信息暂存本机（预留入口） | ✓ 真实记录绑定状态 |
| **情感胶囊拆封** | ● 仅内置演示「欢迎胶囊」（无原声） | ● 仅内置演示「欢迎胶囊」 | ✓ 拆封 TA 寄来的真胶囊 |
| **寄情感胶囊** | 引导登录（禁止无账号调用 STT/写入） | ● 可录可转写，仅存本机模拟寄出 | ✓ 真寄出（支持立即 ~ +3 天定时） |
| **麦麦私聊（文字 + 2 区语音转文字）** | 引导登录弹窗（带演示对话占位预览） | ✓ 真实 SSE 回复与语音转写 | ✓ |
| **相处档案 / 麦麦守护与偏好** | 引导登录弹窗 | ✓ 管理个人偏好（沟通守护需配对后开启） | ✓ 个人偏好 CRUD + 双人守护开关 |
| **沟通守护 / 冲突分析 / 双边调解** | ✗（需登录并配对） | 引导配对弹窗 | ✓ 需双方共同开启沟通守护 |
| **伴侣聊天（文本/语音/图/视频/文件）** | ✗（消息页不显示伴侣项） | 引导配对 | ✓ |
| **共同回忆** | ● 本地演示条目 | ● 本地条目 | ✓ 双方同步只读聚合时间流 |
| **沉浸房间漫游 / 切氛围 / 传暖** | ● 本地白盒/3D 漫游预览 | ● 本地效果 | ✓ 同在状态同步、暖灯共鸣 |
| **房间 30 张照片墙 / 暗房冲印** | 引导登录 | 引导配对 | ✓ 双人共享（上限 30 张） |
| **个人资料编辑 / 账号安全 / 配对解绑** | ✗（提示先注册） | ✓ 可在「我的」输入/生成 6 位码配对 | ✓ 支持解绑（30 天解绑冷静期） |
| **JPush 系统离线推送** | ✗ | ✗（无伴侣触发事件） | ✓ 聊天/定时胶囊送达/想念/状态/冲突（脱敏无正文） |

---

### 2.3 全量页面功能与 UI 排布（与高保真参考图对齐）

#### 1. 底部悬浮导航栏（`FloatingTabBar`）
- 悬浮于安全区上方 8–14dp，Surface L2 圆角胶囊玻璃（高 68dp、圆角 32dp、最大宽 408dp），内含 4 个 Tab 与弹簧滑动暖金选中胶囊：`首页` / `探索` / `消息` / `我的`。

#### 2. 首页 `(tabs)/index`
- **排布（自上而下，单屏紧凑自适应 `height < 760`）**：
  1. **顶部品牌区**：左为双玩偶品牌 Icon + `TimeMate` + 副标题「在意彼此，也照顾自己」；右为「TA 状态」与「你状态」上下叠放凸面玻璃双胶囊（带 `DollGlowDot` 同步呼吸灯点，点击进玩偶灯语页）+ 最右侧 `MaMaiAvatar` 圆形快捷钮。
  2. **Hero 主卡（Surface L3）**：左文右图——「今天过得怎么样？选一张照片和心情，分享你的状态」+ 琥珀渐变按钮「写下此刻心情 >」（跳状态卡发布页）；右侧双玩偶与发光爱心主视觉。
  3. **「你们的状态」横栏**：右侧标注 `双方可见 · 48 小时后下线 >`；展示双方 48 小时内各自最新的 1 张有效状态卡片（单人时为横排卡片带小照片与心情胶囊；双方都有时为半宽双卡并排；空态显示云朵引导卡）。点击弹出拍立得详情弹窗（本人可取消或发新卡覆盖，旧卡自动流入共同回忆）。
  4. **「现在就做」功能格（Surface L2 并排一行双卡）**：
     - 右侧副标题 `轻轻开始就好 ♡`；
     - **仅保留 2 张半宽卡片并排一行**：左为 **「玩偶灯语」**（**仅此卡右上保留「联动」角标**），右为 **「情感胶囊」**（**无角标**）；「沉浸房间」统一放在探索页。

#### 3. 探索 `(tabs)/explore`
- **排布**：顶部大标题 `一起探索` + 副标题「只放你们可以一起进入的空间和共同记忆。」+ 2 张纵向主卡：
  1. **沉浸房间（Surface L3）**：`16:9` / `16:10` 房间封面 + 48dp 底部渐变溶边 + 左上深棕磨砂徽章「暖灯书房 · 暗房胶片」+ 「推门进入 →」进入 `/room`。
  2. **共同回忆（Surface L2）**：珍藏总数徽章（`共 N 条珍藏`）+ 统计芯片（`状态卡片 / 情感胶囊 / 收藏的话`）+ 最近一条珍藏预览 + 「翻开回忆 →」进入 `/memories`。

#### 4. 消息 `(tabs)/messages`
- **上半部分 — 对话列表（Surface L1 卡片）**：
  1. **麦麦**：`MaMaiAvatar` + 未读红点 + 最新对话时间与摘要 → `/mamai`。
  2. **伴侣**（配对后显示）：`UserAvatar` + 未读角标 + 草稿前缀 `[草稿]` 或最新消息类型摘要（`[语音]`、`[图片]`、`[情感胶囊]` 等）→ `/conversation`。
- **下半部分 — 关系洞察双入口（替换旧版私密观察卡片）**：
  1. **入口一：矛盾复盘（`/review`）**：展示守护生效状态胶囊与最近摩擦提醒摘要，点击进入独立页面，拉取「关系阶段评估」时间线与双视角复盘卡片（我方情绪与底层需要、伴侣可能视角、误解点、2–3 条可编辑破冰起手句），支持主动「生成一次复盘」及底部一键跳转到双边调解室。
  2. **入口二：相处档案 · 关系记忆（`/relationship-profile`）**：展示个人沟通偏好总条数徽章与 3 类习惯标签概览（沟通偏好 / 情绪触发点 / 安抚方式），点击进入独立页面，支持**完整查看、手动新增/编辑、删除**本人「个人沟通偏好」，并查看「关系阶段评估」（30 天阶段性中性小结，不打分），顶部可快捷跳转「麦麦守护与偏好」。

#### 5. 我的 `(tabs)/profile`
- **排布**：
  1. 顶部个人资料 Surface L2 卡（头像、昵称、邮箱、配对连接状态，点击进资料编辑/登录）；
  2. **访客提示条规则**：`访客本地体验的数据不会保存，注册后也不会迁移。` **仅在访客未登录状态下显示，已登录状态严禁出现此提示**；
  3. 伴侣绑定/解绑状态卡（未配对显示「输入 6 位邀请码配对」，已配对显示「解除伴侣绑定」→ 触发 30 天解绑冷静期状态机）；
  4. 品牌金句横条：`♡ “能好好表达，也能安心沉默。”`；
  5. **「产品设置」Surface L1 列表**：① 外观主题切换（深夜暖灯 / 晨光暖白）；② **麦麦守护与偏好**（`/profile/mamai-settings`）；③ 账号与安全（`/profile/account`）；④ 连接玩偶（`/doll/connect`）；
  6. 底部轮廓按钮「退出登录 / 登录注册」。

#### 6. 麦麦守护与偏好 `/profile/mamai-settings`
- **排布（按高保真参考图 4 段式结构）**：
  1. **麦麦沟通守护**：双人同时授权才生效的开关胶囊（显示当前状态 `已生效 / 待伴侣同意 / 未开启`；任一方关闭后**立即暂停双方评估与悬浮提醒**，并向伴侣展示一条中性状态变更提示，不暴露关闭原因）。
  2. **隐私与能力边界说明**：明示「默认不开启时麦麦仅响应 1 对 1 主动对话或点选的那一句，绝不自动读取双人聊天」「双方开启沟通守护后，每 5 轮授权对话轻度感知情绪升温或摩擦，结果仅私密推送给你及『矛盾复盘』；极端高风险表达即时推送安全支持卡；绝不回溯历史」。
  3. **语音语气隐式感知**：开关控制，仅在**麦麦对话与双边调解室**发送语音时隐式参考声学语气，**绝不向伴侣界面展示任何情绪标签**；关闭后零等待跳过，不影响语音转文字。
  4. **麦麦记住的偏好速览**：带「清空全部记忆」与单条「删除」按钮（默认保留 60 天，伴侣永远无法查看），并可跳转「相处档案」进行完整编辑与新增。

#### 7. 伴侣聊天页 `/conversation`
- **顶栏**：返回钮 + 伴侣头像（在线圆点）+ 伴侣昵称与「你的伴侣」+ 右侧麦麦快捷钮（拉起约 85%–90% 屏高的 **`MaMaiSheet` 大高抽屉**，保留底层伴侣顶栏可见，抽屉背景须高不透明度严防底层文字“鬼影”）。
- **消息区（Inverted `FlatList`）**：支持文本、语音（支持原声播放与按需 STT 转写气泡）、图片/视频（全屏预览）、文件、Emoji 贴纸、**情感胶囊气泡**（未拆时隐藏正文/音频）、**双边温和沟通邀请卡**（对方可点「进入双边沟通界面」）。支持左滑引用回复、长按操作浮层（跟麦麦聊这句、回应引导、回复、复制、编辑、收藏到共同回忆、撤回/删除、理解反馈标签）。
  - **时限规则**：普通文本支持 **2 分钟内撤回**、**15 分钟内编辑**（标记已编辑）；单方删除随时可用；**已投递的情感胶囊不可编辑或撤回**。
- **底栏**：引用预览条 + 完整版 `MessageComposer`（3 区语音模式 / 文本输入框 / Emoji 面板 / 2×2 `+` 工具面板：`相册`、`拍照`、`文件`、`双边沟通`）。

#### 8. 双边调解室「麦麦温和表达」`/mediation`（与主聊天实时同步，互不隔离）
- **入口抽屉**：在聊天 `+` 面板点击「双边沟通」弹出底部选项：**`自己先用`**（不发邀请卡，直接在调解视角润色发送）或 **`邀请 {伴侣名} 一起进入`**（向主聊天发送柔和邀请卡，双方同意后共同进入）。也可由全局顶部冲突悬浮窗或矛盾复盘页直接拉起。
- **页面排布与交互（见 [ADR-0002](file:///c:/Users/junwen/Desktop/timemate-hack/docs/adr/0002-bilateral-mediation-synced-to-main-chat.md)）**：
  - **顶栏**：麦麦头像 + `麦麦温和表达`（副标题显示 `自己先用` 或 `双边同屏 · 帮把刺去掉、留住真实心意`）+ 右侧 `[结束双边沟通]` 退出按钮；下方固定提示条「发送前会由你亲自确认：按麦麦推荐、修改后发送，或坚持原话」。
  - **聊天流（同步、互不隔离）**：直接映射并实时同步当前伴侣主聊天流，**所有图片、语音播放条、贴纸、情感胶囊等富媒体气泡必须与主聊天一致完整渲染（严禁只显示 `[附件消息]` 占位文字）**。
  - **协同与隐私规则**：
    - **无轮流锁、无输入状态透出**：同屏自由发言，**不强制轮流麦，也绝不向对方展示「对方正在整理表达…」等润色中状态**。
    - **简化输入栏（文字 + 2 区语音转文字 + `请麦麦整理`）**：用户输入文字或使用 2 区语音（松手转文字 / 上滑取消）点击「请麦麦整理」后，麦麦在本地弹出私密选单，提供 **2 个温和改写案例 + 1 个坚持发原话**（均可微调），**仅当用户最终亲自点选确认发送后，该条消息才正式写入伴侣主聊天流并同步上屏**。

#### 9. 麦麦私密对话页 `/mamai` & 大高抽屉 `MaMaiSheet`
- **排布**：
  - **顶栏**：返回/关闭钮 + 麦麦头像（在线绿点）+「麦麦 · 你的私密关系助手」+ 右侧双胶囊钮 **`[新话题]`** 与 **`[守护与偏好]`**（跳转 `/profile/mamai-settings`）。
  - **对话流**：流式 SSE 气泡 + 结构化富文本块（对比表格、MI×EFT 冰山渐进选择题、可点击带入的草稿卡）；开启新话题时显示「开始新话题」分割线与 **3 条可点击预设破冰句 + `[换一组]`** 按钮。
  - **简化输入栏**：**目前仅支持「文本输入」与「2 区语音输入（按住说话松手转文字直接发送，上滑取消）」**，**关闭 Emoji 面板与 `+` 工具面板**。

#### 10. 情感胶囊页 `/emotion/capsule` & `/emotion/capsule-result`（纯软件化 + 定时）
- **管理页**：顶部双 Tab（`TA 寄来的` / `我寄出的`）+ 7 天已拆自动归档「年轮册」折叠组 + 底部悬浮琥珀按钮「寄一枚情感胶囊」。
  - **封存抽屉（不强制录音）**：支持纯文字直接打字封存，录音按钮为可选项（录完保留原声并支持封存时可选转文字预览，但在拆封前对收件人全脱敏）；提供 **「寄出时间」选择器**：支持 **`立即寄出` 至 `未来 3 天（72 小时）内` 任意时间点，精确到分钟**；可选心情贴纸。
  - **我寄出的列表**：定时中的胶囊显示「定时中 · MM月DD日 HH:mm 送达」标签，**仅在 `delivered_at IS NULL` 投递前支持取消撤回**。
- **预览页 `capsule-result`**：只要填写文字 **或** 录制语音即可进入预览页；点击「轻点试拆封」翻转展示原声播放条与正文，支持「重新合上封蜡」→ `[返回修改]` / `[发送给 TA]`。
- **拆封浮层 `CapsuleUnsealSheet`**：**无任何硬件玩偶播放按钮**；拆封后展示心情贴纸、信件正文与可选「点击收听封存的原声」播放条，已拆卡片支持手动收进年轮册。

#### 11. 其他核心页面
- **沉浸房间 `/room`**：全屏 3D 屋（`3/4` 机位 + 7 站点药丸）+ 氛围切换抽屉 + 暗房胶片冲印弹窗（支持从手机相册或「共同回忆/状态卡」导入照片）+ **30 张双人共享照片墙**（点击翻面查看手写笔记；已满 `30/30` 张时再冲印必须弹窗提醒「照片墙已满 30 张」，引导用户选择替换旧照片或先取下一张，原回忆/聊天照片不删）。
- **玩偶灯语 `/doll/light` & 连接 `/doll/connect`**：居中发光大爱心（`轻拍传暖` 本地暖光散出）+ 2×4 八态灯语矩阵（想念 / 出门 / 睡前 / 入睡 / 在家 / 失联 / 待配对 / 守夜开关）+ 亮度滑条（10%–100%）+ 底部 `[同步我的灯语]`；`/doll/connect` 作为未来硬件预留绑定状态页。
- **状态卡片 `/emotion/card` & `card-preview`**：带胶带贴纸的拍立得编辑器（可选拍照/相册图 + 12 种心情 6×2 网格 + **`0/120` 字数限制**底部留言）→ 盖章动效发布 48h 状态卡。
- **共同回忆 `/memories`**：筛选（全部 / 状态卡片 / 情感胶囊 / 收藏的话）+ 只读时间流卡片。**胶囊可见性红线**：仅收录 **`delivered_at IS NOT NULL AND capsule_opened_at IS NOT NULL`** 的已投递且已拆封胶囊；用户在共同回忆中移除条目（`memory_removed_at`）仅从回忆聚合流隐藏，不删除聊天原消息。
- **认证与配对页组**：`/(auth)/login`（含「忘记密码？」「暂不登录，返回体验」）、`register`（昵称 + 邮箱 + ≥8 位密码）、`forgot-password`、`/pairing`、`/profile/edit`、`/profile/account`。

---

### 2.4 全局顶部冲突悬浮窗交互流（全局 Overlay）

- **挂载位置**：App 根布局 `RootNavigator` 之上（SafeArea `top: insets.top + 8`），任意路由均可触发。
- **视觉与动效**：高不透明度 Surface L2/L3 暖琥珀玻璃浮层条，Reanimated 弹簧滑入，非模态不阻塞底部操作，支持上滑或点 `✕` 收起。
- **双端协同**：收到 `relationship.conflict_prompt` 后双方弹出提示，按钮 `[进入双边沟通]` / `[先不用]`；若 A 先进入调解室发出邀请，B 端文案实时更新为「`{伴侣名}` 已进入双边沟通，等你一起」，按钮变为 `[立即加入]`；点击「先不用」后记录 `evaluation_id` 冷却忽略，本周期不再打扰。

---

### 2.5 输入栏与键盘状态流转规范

App 全局使用 `android.softwareKeyboardLayoutMode: "resize"`，**严禁叠加多重 `KeyboardAvoidingView` + 手动 `paddingBottom`**，通过 `react-native-keyboard-controller` 获取 UI 线程 `imeHeight` / `imeProgress` 并持久化键盘高度至 `SecureStore`，实现面板与软键盘**像素级等高**。

按页面分为两种形态的 Composer：
1. **伴侣主聊天完整版 `MessageComposer`**：`mode ∈ {'none', 'keyboard', 'emoji', 'toolbar', 'voice'}`，支持 `holdSlot` 防闪断交接与 **3 区按住说话浮层**（松手发送原声 / 左半屏上滑取消 / 右半屏上滑转文字）。
2. **麦麦 / 调解室简化版 `AgentComposer`**：`mode ∈ {'none', 'keyboard', 'voice'}`（无 Emoji 与 `+` 工具面板），支持 **2 区按住说话浮层**（松手转文字发送或填入整理 / 上滑取消）。

| 当前状态 (`mode`, `holdSlot`) | 触发事件 (`ComposerEvent`) | 下一状态 (`mode`, `holdSlot`, `instantSwap`) | 触发副作用 | 动画与避让行为 |
| :--- | :--- | :--- | :--- | :--- |
| `(none, null)` | `PRESS_INPUT` / `REQUEST_FOCUS` | `(keyboard, null, false)` | `focus_input` | 软键盘升起，输入栏随 `imeHeight` 同步上移，稀疏列表按真实高度上推 |
| `(none, null)` | `PRESS_VOICE_TOGGLE` | `(voice, null, false)` | `dismiss_keyboard` | 250ms 滑入「按住说话」条（伴侣聊天为 3 区手势；麦麦/调解室为 2 区转文字手势） |
| `(none, null)` | `PRESS_EMOJI_TOGGLE` / `PRESS_TOOLBAR_TOGGLE` | `(emoji\|toolbar, null, false)` | `dismiss_keyboard` | 仅完整版支持：250ms cubic 展开等高 Emoji 或 2×2 工具面板 |
| `(keyboard, null)` | `PRESS_EMOJI_TOGGLE` / `PRESS_TOOLBAR_TOGGLE` | `(emoji\|toolbar, null, true)` | `dismiss_keyboard` | **瞬间等高切换**（跳过展开动画防先塌陷再弹起） |
| `(emoji\|toolbar, null)` | `PRESS_INPUT` / `REQUEST_FOCUS` / 再点当前钮 | `(keyboard, <原面板>, true)` | `focus_input` | **防闪断交接**：`holdSlot` 占位，监听 `imeProgress >= 0.99` 后派发 `KEYBOARD_SHOW` 归零面板 |
| `(emoji, null)` ↔ `(toolbar, null)` | 点击另一面板按钮 | `(目标面板, null, true)` | `none` | 总高度不变，内部内容 180ms 交叉淡入 |
| 任意非 `none` 状态 | `DISMISS_ALL` | `(none, null, false)` | 若原为 `keyboard` 则 `dismiss_keyboard` | 统一收起所有面板与键盘 |

---

## 三、后端设计架构与 AI / 记忆 / IPI 安全链路

### 3.1 推荐后端工程目录（`apps/api/app/`）

采用 FastAPI + Python 3.12 + SQLAlchemy 2.0 + Alembic + Pydantic v2，**生产固定单 Worker（`--workers 1`）进程内维护实时总线与定时调度**（见 [ADR-0001](file:///c:/Users/junwen/Desktop/timemate-hack/docs/adr/0001-single-worker-in-memory-realtime.md)）。

```text
apps/api/app/
├── main.py                  # FastAPI 应用装配、中间件链、lifespan（含 30s 定时胶囊投递协程）
├── settings.py              # Pydantic Settings（production 强制校验密钥并关闭 /docs /redoc）
├── db.py / errors.py / observability.py / rate_limit.py
├── models/                  # SQLAlchemy ORM 实体
├── auth/                    # 邮箱认证、Refresh 轮换、邮箱验证码、找回密码、注销（含防爆破限流）
├── couples/                 # 6 位配对邀请码、双人绑定、30 天解绑冷静期与提前释放状态机、monitoring_consent
├── messages/                # 双人消息（含调解来源标记与 2m 撤回/15m 编辑）、WS /live、胶囊拆封与 3 天内定时调度
├── media/                   # MinIO 预签名上传签发（按 couple_id 路径前缀隔离 + 体积/后缀强校验）
├── status_cards/            # 48h 状态卡（每人限 1 张生效，120 字上限）
├── common_memories/         # 共同回忆聚合（状态卡 + 已投递且已拆封胶囊 + 收藏消息）
├── mamai/                   # 麦麦私聊（REST + SSE）、对话话题摘要压缩、个人沟通偏好 CRUD、双边温和转译 2 案例
├── monitoring/              # 哨兵每 5 轮评估、冲突悬浮提示推流、双视角矛盾复盘、关系阶段评估时间线
├── response_guidance/       # 单条消息 AI 回复引导
├── understanding_feedback/  # 消息理解反馈标签
├── speech_to_text/          # FunASR SenseVoice（或 2GiB 档云端 STT 降级）与声学语气标签剥离
├── room/                    # 沉浸房间状态、暖灯共鸣、30 张共享照片墙与暗房冲印、WS /room/live
├── doll_light/              # 玩偶 8 态、守夜、亮度、心跳、想念事件（纯软件闭环 + DollMqttBridge 预留）
├── push/                    # JPush 设备登记与脱敏异步推送
├── ai/                      # Provider 路由、RAG 混合检索、IPI 四层安全护栏、24 分片夜间记忆汇总
├── trace/                   # 麦麦离线评测 Trace 埋点与脱敏只读查询（含 ASR/效用/开销评测）
└── jobs.py                  # 每小时分片批处理（解绑 30 天物理清理 / 90 天 Trace 清理 / %24 记忆汇总）
```

---

### 3.2 全新 V1 数据库 Schema（PostgreSQL 16 + pgvector）

新项目从初始迁移 `0001` 起步，核心表结构设计如下：

1. **用户与关系域**：
   - `users`（id, email, password_hash, nickname, avatar_key, avatar_url, gender, email_verified_at, vocal_emotion_enabled, room_copresence_enabled, deleted_at）
   - `refresh_tokens`（token_family_id, rotated_from_id, grace_until，防弱网重放误吊销）
   - `account_tokens`（邮箱验证码 / 重置密码令牌，15m 有效，错 5 次作废）
   - `push_devices`（user_id, registration_id, platform, enabled）
   - `couples`（id, unlinked_at, purge_after_at，支撑 30 天解绑冷静期）
   - `couple_members`（couple_id, user_id PK, monitoring_consent_at）
   - `couple_invitations`（6 位码 hash、24h 过期、单次使用；单用户防爆破每小时错 10 次锁定）
2. **共享沟通域**：
   - `messages`：
     - 核心列：`id`, `couple_id`, `sender_id`, `content`, `message_type`（`text|voice|image|video|file|sticker|capsule`）, `metadata_json`（含 `source: "chat" | "mediation"` 与调解会话标识）, `idempotency_key`（唯一约束）, `reply_to_id`, `created_at`, `edited_at`, `recalled_at`, `favorite_at`, `memory_removed_at`
     - **胶囊专属列**：`capsule_opened_at`, `capsule_archived_at`, **`scheduled_deliver_at`**（TIMESTAMPTZ, nullable，上限 `created_at + 72h`）, **`delivered_at`**（TIMESTAMPTZ, nullable；即时胶囊创建时等于 `created_at`，定时胶囊创建时为 `NULL`）
     - **关键索引**：`ix_messages_scheduled_pending (scheduled_deliver_at) WHERE delivered_at IS NULL`
   - `message_reads`、`message_deletions`、`status_cards`（`note` ≤ 120 字符，`expires_at = created_at + 48h`）、`understanding_feedbacks`
3. **麦麦 AI 与守护域**：
   - `assistant_episodes`（对话话题摘要：`active/archived`, `anchor_message_id`, `summary`）
   - `assistant_messages`（role: `user|assistant|divider|system_card`, `metadata_json`）
   - `knowledge_cards`（智谱 `embedding-3` **`vector(1024)`** 列 + tags/region/category，用于 RAG 混合检索）
   - `user_private_memories`（个人沟通偏好：`user_id`, `category: communication_preference|emotional_trigger|soothing_style`, `summary`, `confidence`, `expires_at=60天`, 单人上限 15 条）
   - `relationship_evaluations`（关系阶段评估：`couple_id`, `state: normal|warning|conflict|high_risk`, `confidence`, `signals`, `rolling_summary`, `should_notify`, `window_start_at`, `window_end_at`, `expires_at=30天`）
   - `conflict_analyses`（双视角矛盾复盘：`couple_id`, `requester_user_id`, `evaluation_id`, `sufficient_evidence`, `evidence_gap_reason`, `analysis_payload JSON`, `expires_at=30天`）
   - `mamai_traces` & `mamai_trace_spans`（脱敏评测日志，90 天自动清理，记录注入拦截、意图校验与延迟开销）
4. **玩偶与空间域**：
   - `doll_light_states`（user_id, state, dnd_enabled, brightness_percent, rev, heartbeat_at）、`doll_bindings`、`doll_miss_events`（status: `live|stored|expired`）
   - `couple_room_states`（couple_id, atmosphere, lamp_lit_by_user_id, lamp_lit_at）、`room_darkroom_prints`（source_type: `upload|status_card|memory`, photo_object_key, negative_object_key, `wall_slot_index` 1..30，双人共享上限 30 条）

---

### 3.3 AI Harness、IPI 四层纵深安全防御与自动化流水线

1. **多模型路由与超时预算（`ai/providers.py`）**：
   - **主对话 / 温和转译路由 `primary`**：DeepSeek Chat 优先 → 智谱 GLM Flash 序列降级（带信号量限流 `glm_max_concurrency=2`）。
   - **后台评估路由 `fast_async`**：智谱 Flash 优先 → DeepSeek 兜底。
   - **多模态视觉路由 `vision`**：智谱 `glm-4.6v-flash` 生成客观 1–2 句图片描述（禁止揣测心理动机）。
   - **向量检索路由 `embedding`**：智谱 **`embedding-3`（`dimensions=1024`）**，复用 `ZHIPU_API_KEY`。
   - **全链路超时预算**：单请求 `25s`、总截止 `60s`，全部失效时退回本地规则兜底，保证核心聊天与 UX 不阻塞。
2. **RAG 混合检索与 60 张亲密关系知识库**：
   - **知识库构成**：直接基于 `catalog.yaml` 与 60 张结构化卡片（20 张 Gottman/EFT/NVC/依恋经典理论卡 `theory`、20 张异地高频冲突咨询实务卡 `counselor`、20 张东西方关系电影隐喻卡 `film`），每张卡携带 `conflict_tags`、`applicable_skills`、`region`、`work_type` 与 `reusability_score`。由于 V1 将独立私密倾诉归并入「麦麦私聊」，`api-seed` 写入时将 `private-vent-reflection` 标签归一化映射为 `mamai-chat`。
   - **检索策略**：使用 RRF（Reciprocal Rank Fusion）融合关键词标签命中与 `pgvector` 语义检索（1024 维 Embedding），电影/案例卡带 8 轮冷却防止复读。
3. **麦麦四重角色隔离、足够证据门控与语音情绪融合（见 [ADR-0005](file:///c:/Users/junwen/Desktop/timemate-hack/docs/adr/0005-mamai-role-modes-and-evidence-gate.md)）**：
   - **四重角色隔离**：严格区分 `private_companion`（`mamai-chat` / `episode-compaction`）、`response_coach`（`response-guidance`）、`bilateral_relay`（`bilateral-relay`：判定 `warm_or_neutral | tense_or_hurt | harsh_or_blaming` 三档效价，生成 `gentle_draft` 与 `empathy_draft` 两版同人称 `我 -> 你` 草稿并严防视角反转）与 `neutral_observer`（`sentinel-eval` / `conflict-mediation`）。
   - **足够证据门控与非打分原则**：仅在双授权对话窗口满足「7 天内 ≥ 5 个有效双向回合、双方各 ≥ 2 条可分析贡献、且 ≥ 3 条实质贡献」时才允许生成双视角矛盾复盘；不足时如实说明缺口，绝不编造双边结论。任何评估与复盘**只输出离散状态（`normal | warning | conflict | high_risk`），绝不输出亲密度百分比或分数**；复盘结果默认仅对发起者本人私密可见。
   - **个人沟通偏好提炼约束**：仅从用户本人的 `AssistantMessage` 发言中提炼（规则种子匹配 + 夜间提炼），**绝不从伴侣聊天记录跨界写入**；经 `validate_safe_output` 校验且单条 `≤ 240` 字符、单人上限 `15` 条、`60` 天自动过期。
   - **语音语气隐式感知机制（提炼自 `CN 122676817 A` 并受 TimeMate 隐私护栏约束）**：
     - **跨模态语义-声学对齐**：开启 `vocal_emotion_enabled` 时，联合分析 SenseVoice 声学语气与文本语义，识别“文字平淡/客套但声学紧绷或低落”的隐性情绪（如说反话场景）；**原始情绪标签仅内部参考，严禁向伴侣界面裸露**，关闭开关时零等待跳过；
     - **时序衰减冲突权重**：结合近期互动脉络做指数时间衰减加权（近期摩擦权重高于久远记录），避免仅凭孤立单句或陈旧记录误报冲突；
     - **干预响应度 $R$ 闭环评测**：在 `mamai_traces` 中追踪温和改写或破冰建议发出后，后续几轮对话紧绷信号与负面表达的降幅（干预响应度），用于离线评估与调优 RAG 策略卡片排序（不启用无授权全天候室内拾音，也不做跨情侣外部策略自动写库）。
4. **IPI（间接提示注入）四层纵深安全护栏（结合最新智能体安全规范）**：
   - **① 数据面（接入前治理 / Spotlighting）**：伴侣聊天文本、Vision 图片描述、STT 转写文本与 RAG 外部知识卡片进入上下文前，先执行格式规范化、长度截断、危险定界符转义与显式命令模式预筛，并标注不可信来源标签。
   - **② 控制面（上下文构造约束 / Instruction Hierarchy & StruQ）**：强制「系统指令 > 用户指令 > 外部数据」优先级契约；所有伴侣文本、图片客观描述与语音转写结果**一律不得进入 `system` prompt**，必须隔离封装入 `user` 消息的 `<untrusted_data>` 只读块中；在话题摘要、裁剪与重排序过程中严禁丢失来源信任边界。
   - **③ 执行面（CaMeL / IPIGuard 能力解耦）**：将麦麦的语言生成能力与系统写操作彻底解耦——**麦麦不具备直接向伴侣发消息、写数据库业务状态、修改守护开关或发外部推送的 Tool Calling 权限**；一切外发表达（温和转译案例、破冰起手句、情感胶囊、安全支持卡）均须经过后端确定性结构校验与用户显式点击确认。
   - **④ 状态与协作面（防 AgentPoison 记忆投毒 + 轨迹归因 + Safety 旁路）**：
     - **防记忆投毒**：个人沟通偏好与关系评估写入前均经校验隔离，单次异常/对抗载荷绝不自动固化为长期偏好；
     - **Safety Event 严格旁路与多模态延迟重检（[ADR-0003](file:///c:/Users/junwen/Desktop/timemate-hack/docs/adr/0003-safety-event-strict-isolation.md)）**：检测到自伤/自杀/暴力风险时（含语音 STT 转写文本与 Vision 图片描述首次落库时的延迟重检 `on_multimodal_metadata_persisted`），走严格 JSON Fail-Closed 校验，仅向**触发用户本人**的麦麦会话下发求助热线卡（兜底包含希望24热线 `400-161-9995` 等官方援助通道，按 `source_message_id` 幂等去重），**绝不写入记忆、绝不计入伴侣评分、绝不通知伴侣、绝不触发冲突悬浮窗**；
     - **输出与轨迹评测**：输出层剥离 `<think>` 标签并拦截临床诊断词（NPD/BPD 等）、提示词泄露及虚假代发句式；`mamai_traces` 离线评测纳入 **ASR（攻击成功率）× 任务效用 × 防御开销** 三维综合评估。
5. **定时胶囊、24 分片夜间汇总与解绑清理闭环**：
   - **定时胶囊投递协程**：在 FastAPI `lifespan` 中每 30 秒查询 `scheduled_deliver_at <= now() AND delivered_at IS NULL` 的记录（`SKIP LOCKED`），置 `delivered_at = now()` 后广播 `message.new`（对收件人维持 `capsule_sealed: true` 剥离正文/音频）并触发脱敏 JPush。
   - **24 分片错峰汇总**：`jobs` 容器每小时运行一次，按 `sha256(entity_id)[:4] % 24 == current_hour` 分批（`BATCH_SIZE = 50`）扫描当前 `1/24` 用户提炼「个人沟通偏好」；对双方均已授权且未解绑的情侣（仅扫描 `created_at >= max(monitoring_consent_at)` 且未撤回的语音，每次每对上限 `10` 条）执行语音语气汇总与阶段记录，避免单点并发峰值。
   - **30 天解绑冷静期状态机**：发起解绑后置 `couples.unlinked_at` 与 `purge_after_at = +30d`，双人空间冻结为只读；期间双方均同意可撤销解绑；若任一方确认与新人配对，须先二次确认「提前结束冷静期并释放关系」，解除 `couple_members` 占槽后再绑定新关系；满 30 天由 `jobs` 物理清理共享数据（保留个人账号与本人偏好记忆）。

---

## 四、前后端连接方式、上传配额与安全限流契约

| 通信通道 / 策略域 | 协议与端点格式 | 鉴权、配额与安全策略 | 核心数据流 |
| :--- | :--- | :--- | :--- |
| **REST API** | `HTTPS https://api.<domain>/api/v1/*` | `Bearer <JWT>`（Access 240m + Refresh 90d 单飞刷新）；消息发送强制 `Idempotency-Key`；生产关闭 `/docs` `/redoc`；`/trace/*` 强校验 `TRACE_ADMIN_TOKEN` | 账号、配对/解绑、消息分页（2m 撤回/15m 编辑）、胶囊、状态卡、调解、记忆与复盘、房间/玩偶 |
| **主实时信道** | `WSS wss://api.<domain>/api/v1/messages/live/{couple_id}` | Native 用 `Authorization` Header（开发调试支持子协议）；支持 `?since_seq=`（128 条环形缓冲重放）；25s ping / 10s pong 指数退避重连 | `message.new`（含调解同步消息，脱敏未拆胶囊）、`message.read`、`doll_light`、`relationship.state_card`、`relationship.conflict_prompt`、`bilateral.invite/accept` |
| **沉浸房间信道** | `WSS wss://api.<domain>/api/v1/room/live/{couple_id}` | Socket 生命周期驱动 `RoomPresenceTracker` 同在状态 | `room.copresence`、`room.atmosphere_updated`、`room.lamp_resonance`、`room.print_added/removed` |
| **麦麦流式问答** | `POST /api/v1/mamai/messages/stream`（`text/event-stream`） | `Bearer <JWT>` + `client_request_id` / `Idempotency-Key` | SSE：`meta` → `delta` → `done`（含表格/选择题/草稿卡 JSON）；断流回退普通 POST 幂等重放 |
| **对象存储直传与媒体配额** | `HTTPS https://media.<domain>`（内网 `http://minio:9000`） | 服务端用 `S3_PUBLIC_ENDPOINT` 直接生成 SigV4 预签名 URL（严禁内网 URL 字符串替换 host）。**硬上限**：图/拍立得/头像 `≤ 10 MB`；语音/胶囊原声 `≤ 60s`（`.m4a`）；视频 `≤ 50 MB` 且 `≤ 60s`；文件 `≤ 20 MB`（禁可执行后缀） | 客户端直接 `PUT` 上传，服务端按 `couple_id` 路径前缀校验权限 |
| **认证与防爆破限流** | Redis 令牌桶 + 滑动窗口 | 邮箱验证码/重置码：`60s` 冷却、`15m` 有效、错 `5` 次作废、单 IP 每小时 `≤ 10` 次；6 位数字配对码：单用户每小时错 `≤ 10` 次 | 防止邮件接口盗刷与 6 位配对码枚举 |
| **系统离线推送** | JPush Android SDK + 极光 REST API | 守夜模式与持有活跃 `/live` WS 时静默免推；**推送体严禁携带任何聊天或胶囊正文** | 新消息、定时胶囊送达、想念、状态更新、冲突温和沟通邀请 |
| **硬件同步扩展（预留）** | FastAPI `DollMqttBridge` → MQTT Broker (`doll/{pair}/{slot}/...`) | 仅处理灯语 4 态、守夜、亮度与想念；**按 `couple_id` 派生独立 Topic 与设备凭证，不与情感胶囊产生任何联动** | 玩偶端灯光状态同步（V1 纯软件，保留接口） |

---

## 五、服务器、API 与基础设施从 0 部署规格

### 5.1 推荐单机生产架构（云主机 ECS + Docker Compose + 宿主机 Nginx）

- **计算资源**：Ubuntu 22.04+，**推荐最低配置 `2 vCPU / 4 GiB RAM`**（若选用 `2 GiB RAM + 2 GiB Swap` 紧凑机型，须通过配置档关闭本地 FunASR PyTorch 容器，语音转文字降级走云端 STT API 以防 OOM）。
- **域名与 TLS 网关**：准备已备案域名，配置 A 记录 `api.<domain>`（API + WSS）与 `media.<domain>`（MinIO S3）；宿主机 Nginx 监听 `80/443`，Certbot 自动续期证书，反代 `api.<domain>` → `127.0.0.1:8001`（开启 WebSocket `Upgrade` 透传），`media.<domain>` → `127.0.0.1:9000`。
- **安全组放行端口**：仅开放 `22`、`80/443`；`5432`（Postgres）、`6379`（Redis）、`9001`（MinIO Console）**全部绑定 `127.0.0.1`**，运维通过 SSH 隧道访问。

### 5.2 Docker Compose 核心服务编排

1. **`postgres`**：`pgvector/pgvector:pg16`（`shared_buffers=256MB`, `max_connections=50`）。
2. **`redis`**：`redis:7-alpine`（`--appendonly yes` + 密码认证）。
3. **`minio` & `minio-init`**：私有存储桶 `app-private`（禁用匿名访问，仅允许预签名 URL 读写）。
4. **`funasr`**（可选 Profile）：轻量化 GGUF SenseVoice 服务（或 `--profile bundled-stt`），仅暴露内网 `http://funasr:8000`；`api` 容器内置 `ffmpeg` 将 `.m4a` 转为 `16kHz mono .wav`。
5. **`api-migrate`**：执行 `alembic -c alembic.ini upgrade head` 后退出。
6. **`api`**：Python 3.12-slim，`uvicorn app.main:app --host 0.0.0.0 --port 8001 --workers 1 --proxy-headers --forwarded-allow-ips <nginx_ip>`，内置 30 秒定时胶囊协程。
7. **`jobs`**：每小时执行维护脚本（解绑 30 天物理清理、90 天 Trace 清理、`% 24` 错峰记忆汇总）。
8. **`api-seed`**：按需写入 RAG 知识卡片并调用智谱 `embedding-3` 计算 1024 维向量。

### 5.3 从 0 初始化与上线检查清单

| 阶段 | 必做项 | 说明 |
| :--- | :--- | :--- |
| **1. 密钥与环境变量（`.env.prod`）** | 生成高强度随机密钥（`openssl rand -hex 32`） | 必填 `ENVIRONMENT=production`、`JWT_SECRET`、`INVITATION_SECRET`、DB/Redis/MinIO 密码、`DEEPSEEK_API_KEY`、`ZHIPU_API_KEY`、`JPUSH_APP_KEY`/`MASTER_SECRET`、`SMTP_*`（阿里云邮件推送）、`TRACE_ADMIN_TOKEN` |
| **2. 数据与镜像备份脚本** | 配置每日定时 `pg_dump` + `mc mirror` + `SHA256SUMS` | 必须同步配置异地备份目标（如 OSS），避免单机损毁丢失数据 |
| **3. 服务端启动与健康核验** | 拉起存储 → 迁移 → RAG Seed → 起 `api` 与 `jobs` | 验证 `GET /api/v1/health` 返回 `200` 且 `GET /api/v1/health/dependencies` 中 `database`、`redis`、`object_storage` 均 `ready`；验证 `/docs` 已关闭 |
| **4. 移动端打包（Android APK）** | Windows 将构建目录置于短路径（如 `D:\app-build\a\android`）避开 CMake 260 字符上限 | 注入 `EXPO_PUBLIC_API_BASE_URL=https://api.<domain>`，`usesCleartextTraffic=false`，配置 JPush 原生插件与深色启动屏插件，打出 `arm64-v8a` Release APK 后用双台真机完成 M1/M2 全链路验收 |

---

## 六、工程避坑红线清单（开发期必检）

1. **玻璃组件与阴影**：Surface L2/L3 卡片在 Yoga 下若父级无明确高度**严禁内层直接加 `flex: 1`**（会导致整卡塌成 2px 细线）；阴影外层**严禁设 `overflow: 'hidden'`**（iOS 会切掉全部阴影）。
2. **弹窗与大高抽屉不透明底**：所有覆盖在底层列表/标题之上的浮层（胶囊抽屉、拆封卡、冲突悬浮窗、`MaMaiSheet` 大高抽屉）底色须为不透明同色系或极高不透明度，否则底层高对比文字会透出“鬼影”。
3. **双边调解富媒体一致性**：双边调解室「麦麦温和表达」直接复用主聊天消息渲染组件，**图片、语音、贴纸等富媒体气泡必须完整渲染，严禁退化为 `[附件消息]` 文本占位**；同时绝不透出「对方正在输入/润色」状态。
4. **3D 保 UV 与光影预算**：高模禁止 `Smart UV Project` 重烘；移动端严禁开全局天花板补光与不透明台灯罩；照片墙强制 `512×512` 压缩纹理与 30 张上限拦截。
5. **时区与测试**：移动端跑 Jest 单元测试必须注入 `TZ=Asia/Shanghai`，避免跨日/昨天时间格式化在 UTC Runner 下假失败。
6. **隐私与安全不可妥协**：
   - 未到 `scheduled_deliver_at` 的定时胶囊与未拆封胶囊，**服务端必须在接口与 WS 推送层彻底剥离正文、转写文本与音频 URL**；
   - Safety Event（自伤/暴力）**只私密提示当事人**，绝不向伴侣发推送、写入记忆或弹出双边冲突悬浮窗；
   - 严禁将任何密钥、`.env*`、`.jks` 签名证书提交进 Git 仓库。
