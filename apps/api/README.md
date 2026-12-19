# TimeMate 后端开发与协作操作手册

欢迎加入 **TimeMate**！本手册面向负责 **后端、实时通信、AI 安全护栏与容器化部署（`apps/api/` & `infra/`）** 的同学。前端与 3D 体验由搭档（`@chenjunwen097-droid`）在 `apps/mobile/` 独立推进，双方通过 `main` 分支与 API/WS 契约高效并行。

---

## 零、仓库地址与拉取起步

- **GitHub 仓库**：`https://github.com/chenjunwen097-droid/TimeMate`（公开仓库）
- **协作者确认**：`@chenjunwen097-droid` 已向 `@EXUGEM` 发送协作者邀请，请在 GitHub 通知或邮箱接受邀请以获得分支推送权限。

```powershell
# 1. 克隆仓库到本地
git clone https://github.com/chenjunwen097-droid/TimeMate.git
cd TimeMate

# 2. 确认你的 Git 提交身份
git config user.name "你的名字"
git config user.email "你的邮箱"

# 3. 从 main 拉出首个后端开发分支（不要直接在 main 上写代码）
git checkout -b feat/be-schema-auth
```

> 💡 `.github/CODEOWNERS` 已绑定 `@chenjunwen097-droid`（前端）与 `@EXUGEM`（后端）的模块所有权。

---

## 一、写代码前必读（15 分钟对齐全案）

先通读仓库根目录下的设计基线，避免踩到隐私或产品逻辑红线：

1. **[spec.md](../../spec.md)**：全量技术规格（重点看 **第零章、第三章、第四章、第五章、第六章**）。
2. **[GLOSSARY.md](../../GLOSSARY.md)**：统一领域词表（注意区分 `Surface L1/L2/L3` 与 AI 记忆三层；注意玩偶 MQTT Topic 统一用 `doll/` 而非 `pet/`；已舍弃「私密日记」与独立「私密倾诉」）。
3. **架构决策记录（`docs/adr/`）**：
   - `0001-single-worker-in-memory-realtime.md`：生产固定 **单 Worker（`--workers 1`）**，WS 广播与 30 秒定时胶囊协程在 FastAPI 进程内运行。
   - `0002-bilateral-mediation-synced-to-main-chat.md`：双边调解室确认发出的消息**直接写入伴侣主聊天 `messages` 流**，不建隔离表、不暴露「正在输入/润色」状态。
   - `0003-safety-event-strict-isolation.md`：检测到自伤/暴力高风险信号时，**仅向触发用户本人的麦麦会话发求助卡**，绝不写记忆、不通知伴侣、不触发冲突悬浮窗。
   - `0005-mamai-role-modes-and-evidence-gate.md`：麦麦四重角色视角隔离、不输出亲密度打分/百分比、矛盾复盘须过「7 天内 ≥ 5 有效双向回合 / 双方各 ≥ 2 可分析贡献 / ≥ 3 实质贡献」足够证据门控。

---

## 二、你的代码所有权与目录范围

- **由你全权负责**：`apps/api/`、`infra/`
- **不要直接修改**：`apps/mobile/`（除非与前端提前对齐）
- **改动需双方 Review（见 `.github/CODEOWNERS`）**：`spec.md`、`GLOSSARY.md`、`docs/adr/`

---

## 三、本地环境从 0 启动

### 1. 准备环境变量（严禁提交 `.env`）

```powershell
# 在仓库根目录执行
copy infra\.env.example infra\.env
```

按需在 `infra/.env` 中填入本地调试用的 `DEEPSEEK_API_KEY`、`ZHIPU_API_KEY`（`.gitignore` 已拦截 `.env` 和 `.env.*`，**切勿将任何真实密钥提交进 Git**）。

### 2. 启动基础中间件（Postgres + Redis + MinIO）

```powershell
cd infra
docker compose up -d postgres redis minio minio-init
```

确认以下本地端口就绪（均仅绑定 `127.0.0.1`）：
- Postgres（`pgvector/pgvector:pg16`）：`127.0.0.1:5432`
- Redis：`127.0.0.1:6379`
- MinIO S3 / Console：`127.0.0.1:9000` / `127.0.0.1:9001`

### 3. 配置 Python 3.12 环境并跑通服务与单测

```powershell
cd apps\api
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -e ".[dev]"

# 执行数据库迁移（写好 0001 表结构后执行）
alembic -c alembic.ini upgrade head

# 运行测试
python -m unittest discover -s tests -v
# 或使用 pytest
pytest

# 启动本地 API（单 Worker）
uvicorn app.main:app --host 0.0.0.0 --port 8001 --workers 1 --reload
```

启动后访问 `http://127.0.0.1:8001/api/v1/health` 验证返回 `200 OK`（注意：`ENVIRONMENT=production` 时会自动校验强密钥并关闭 `/docs` 与 `/redoc`）。

---

## 四、Git 日常协作规范（防冲突铁律）

1. **短分支小步合并**：
   ```powershell
   git checkout main
   git pull --rebase origin main
   git checkout -b feat/be-auth-pairing
   ```
   每完成一个小闭环（1–2 天）就提 PR 合入 `main`，合并前先 `git pull --rebase origin main`。
2. **Alembic 迁移单线锁**：
   - 任何涉及 `alembic/versions/` 的改动，**合并前必须跑 `alembic heads`**，确保永远只有一个 Head，严禁迁移分叉。
3. **契约同步习惯**：
   - 每完成一组 REST 接口，在本地拉起服务后导出一次 `openapi.json` 或在 PR 说明中列出新增/变更的字段与 WS 事件格式，方便前端同步更新 TS 类型。
4. **PR 自检**：按 `.github/pull_request_template.md` 逐项勾选后提交。

---

## 五、M1 → M2 后端开发顺序与 5 个联调握手点

按以下顺序推进，每到「握手点」和前端同学用真机/本地 Docker Compose 联调 15 分钟：

### 里程碑 M1（核心双人陪伴闭环）
1. **底座（握手 1）**：补全 `app/db.py`、`alembic/versions/0001_initial_schema.py`（建齐 `spec.md` 第 3.2 节表与索引，启用 `vector` 扩展），接通 `/api/v1/health/dependencies` 对 Postgres/Redis/MinIO 的真实探测。
2. **账号与关系域（握手 2）**：
   - `auth/`：邮箱注册/验证/登录/找回密码、Refresh Token 轮换（带 `grace_until` 防弱网并发误吊销）、验证码限流（`60s` 冷却、`15m` 有效、错 `5` 次作废、单 IP `≤ 10 次/h`）。
   - `couples/`：6 位数字配对码（单用户防爆破每小时错 `10` 次锁定）、`couple_members` 绑定、**30 天解绑冷静期状态机**（冻结只读、互同意撤回、绑定新人前须二次确认提前释放）。
3. **沟通、胶囊与麦麦基础（握手 3 — M1 验收）**：
   - `media/`：MinIO 预签名直传（使用 `S3_PUBLIC_ENDPOINT` 直接签名，严禁字符串替换 host），强制校验上限（图 ≤ 10MB、语音 ≤ 60s、视频 ≤ 50MB/60s、文件 ≤ 20MB 禁可执行后缀）。
   - `messages/` + WS `/api/v1/messages/live/{couple_id}`：进程内 `CoupleEventBroker`（128 条环形重放 `?since_seq=`）、2m 撤回 / 15m 编辑、情感胶囊（即时至 `+3 天` 分钟级定时、`lifespan` 30s `SKIP LOCKED` 协程、**未到点或未拆封时服务端彻底剥离正文/转写/音频 URL**）。
   - `status_cards/`：48h 状态卡（每人限 1 张生效，`note ≤ 120` 字）。
   - `mamai/`：DeepSeek 优先 → 智谱 GLM Flash 降级、SSE 流式接口、以及 `bilateral-relay`（返回 `valence` + `gentle_draft` + `empathy_draft`，用户确认后写入 `messages`）。

### 里程碑 M2（空间共鸣与深度守护）
4. **3D 空间、灯语与回忆（握手 4）**：
   - `room/`（WS `/api/v1/room/live/{couple_id}`、30 张共享照片墙上限校验与替换）、`doll_light/`（8 态灯语与 `DollMqttBridge` 预留）、`common_memories/`（只收录**已投递且已拆封**胶囊）。
5. **RAG、IPI 防线、语音情绪与守护（握手 5 — M2 上线）**：
   - RAG Seed：将 `apps/api/knowledge/` 下的 **60 张知识卡** 写入 `knowledge_cards` 并调智谱 `embedding-3`（1024 维）向量化（注意将 `private-vent-reflection` 标签归一化为 `mamai-chat`）；实现 RRF 混合检索 + 8 轮冷却。
   - `speech_to_text/`：接入 FunASR SenseVoice（或 `STT_MODE=cloud_stt` 云端降级）+ 跨模态语义-声学对齐（声学标签仅作麦麦内部参考，严禁裸露给伴侣）。
   - `monitoring/` + `ai/` + `jobs.py`：IPI 四层纵深防御、`on_multimodal_metadata_persisted` 延迟安全重检、哨兵每 5 轮评估、足够证据门控与双视角矛盾复盘、`% 24` 错峰记忆汇总（`compute_shard_slot`）、JPush 脱敏推送（严禁携带正文）及 `mamai_traces`（含 ASR × 效用 × 开销与干预响应度 $R$）。

---

## 六、上线部署提示（参考 `spec.md` 第五章）

- 生产 ECS 推荐最低 **`2 vCPU / 4 GiB RAM`**（若使用 `2 GiB` 机型请保持 `STT_MODE=cloud_stt` 并关闭本地 `funasr` 容器）。
- 宿主机 Nginx 反代 `api.<domain>` → `127.0.0.1:8001`（透传 WS `Upgrade`）与 `media.<domain>` → `127.0.0.1:9000`，数据库/Redis/MinIO Console 严禁暴露公网端口。

---

## 七、后端接手入仓说明（2026-12-19）

后端自 2026-12-19 起由 Muse 接手，按 #3 → #4 → #5 推进。`apps/api/app/` 与 `infra/` 现为入仓实现（原骨架 `app/settings.py` 等已被取代删除），接口契约见同目录 `API.md`，修复验收记录见 `修复验收.md`。`knowledge/` 60 张知识卡与 seeds 保留，作为 RAG Seed 来源。

- 本地测试：`cd apps/api && python -m unittest discover -s tests -v`（SQLite 进程内）。
- Docker 联调：`infra/` 下复制 `.env.example` 为 `.env` 并填真实值（密钥不进 git），`docker compose config --quiet` 后 `docker compose up -d --build`；迁移容器跑 `alembic upgrade head`（单一 head `0002`）。端口仅绑宿主机回环，TLS 反代与媒体 Host 透传由宿主机 Nginx 负责。
- 已知未提供：语音转写（云端 STT 待接，`STT_MODE=cloud_stt` 键名待实现时定）、JPush 推送、MQTT 玩偶桥。Redis 已移除，事件与在线状态为进程内，单实例单 worker。
