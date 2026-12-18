## 变更说明
- 关联里程碑：`[ ] M1` / `[ ] M2`
- 关联模块：
- 是否涉及前后端契约/术语变更：`[ ] 是（已同步 spec.md / GLOSSARY.md）` / `[ ] 否`

## 工程红线自检（TimeMate Spec 第六章）
- [ ] 无任何密钥、`.env*`、`.jks` 签名证书进入本次提交
- [ ] 移动端变更已通过 `tsc --noEmit` 与 `TZ=Asia/Shanghai` Jest 单测
- [ ] 后端变更已通过 `pytest`（如涉及胶囊/守护/安全，已覆盖未拆封脱敏与 Safety 旁路断言）
- [ ] 浮层/大高抽屉已检查不透明底色（无底层鬼影）；Surface L2/L3 阴影外层未设 `overflow: 'hidden'`
- [ ] 如有新增 Alembic 迁移，已确认 `alembic heads` 唯一无分叉
