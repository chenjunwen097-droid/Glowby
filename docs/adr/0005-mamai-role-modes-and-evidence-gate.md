# 0005. 麦麦四重角色视角隔离、状态非打分与足够证据门控

Status: accepted

麦麦（MaMai）在不同业务场景下严禁共用单一提示词信封，必须严格隔离为四种角色模式（Role Modes），并配合三项不可妥协的伦理与证据边界：

1. **四重角色与视角隔离**：
   - `private_companion`（`mamai-chat` / `episode-compaction`）：1 对 1 私人共情与自我梳理；
   - `response_coach`（`response-guidance`）：针对伴侣来信提供共情/倾听/行动三档建议，严禁替伴侣恶意读心；
   - `bilateral_relay`（`bilateral-relay`）：双边调解室「麦麦温和表达」专用，必须严守「我（发送者）→ 你（伴侣）」同向同人称视角并判定三档效价（`warm_or_neutral | tense_or_hurt | harsh_or_blaming`），绝不能把发送者草稿误作伴侣来信回复；
   - `neutral_observer`（`sentinel-eval` / `conflict-mediation`）：双授权中立观察者，不站队批斗，仅输出带不确定措辞的双视角分析与默认仅提问者本人私密可见的复盘结果。
2. **关系状态不等于亲密度打分**：仅输出离散沟通状态（`normal | warning | conflict | high_risk`），绝不展示任何亲密度百分比或量化分数。
3. **足够证据门控**：仅当已授权对话窗口在 7 天内满足 **≥ 5 个有效双向回合、双方各 ≥ 2 条可分析贡献、且 ≥ 3 条实质贡献** 时，才允许生成双视角矛盾复盘；证据不足时必须诚实说明缺口，绝不凭单方私聊或模型幻觉编造双边结论。
