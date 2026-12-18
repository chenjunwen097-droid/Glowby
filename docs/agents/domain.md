# Domain Docs

How the engineering skills should consume this repo's domain documentation when exploring the codebase.

## Before exploring, read these

- **`GLOSSARY.md`** at the repo root (`TimeMate`, `麦麦（MaMai）`, `玩偶（Doll）`, `Surface L1/L2/L3`, `双边调解室`, `沟通守护`, `情感胶囊`, `年轮册`, `共同回忆`, `暗房冲印`, `解绑冷静期`).
- **`docs/adr/`**: read ADRs (`0001`–`0005`) that touch the area you're about to work in.
- **`spec.md`**: authoritative product and technical specification.

## File structure

Single-context repo:

```text
/
├── GLOSSARY.md
├── spec.md
├── docs/adr/
│   ├── 0001-single-worker-in-memory-realtime.md
│   ├── 0002-bilateral-mediation-synced-to-main-chat.md
│   ├── 0003-safety-event-strict-isolation.md
│   ├── 0004-sculta-and-ai3d-uv-preserved-pipeline.md
│   └── 0005-mamai-role-modes-and-evidence-gate.md
├── apps/mobile/
└── apps/api/
```

## Use the glossary's vocabulary

When your output names a domain concept (in an issue title, a refactor proposal, a hypothesis, a test name, a symbol), use the term as defined in `GLOSSARY.md`. Don't drift to synonyms the glossary explicitly avoids (e.g., never use `pet/` instead of `doll/`, never conflate `Surface L1/L2/L3` with memory tiers, never revive removed "私密日记" / standalone "私密倾诉").

## Flag ADR conflicts

If your output contradicts an existing ADR, surface it explicitly rather than silently overriding.
