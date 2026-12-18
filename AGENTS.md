# TimeMate Agent Guide

Authoritative product & architecture baseline: `spec.md`, `GLOSSARY.md`, `docs/adr/0001`–`0005`, and `apps/api/README.md`.

## Agent skills

### Issue tracker

GitHub Issues on `chenjunwen097-droid/TimeMate` via `gh` CLI. See `docs/agents/issue-tracker.md`.

### Triage labels

Canonical 5-role triage labels (`needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`). See `docs/agents/triage-labels.md`.

### Domain docs

Single-context (`GLOSSARY.md` + `docs/adr/` at repo root). See `docs/agents/domain.md`.

## Ownership & Parallel Collaboration

- **Frontend & 3D (`apps/mobile/`)**: `@chenjunwen097-droid` (two parallel frontend agents: Primary Agent + Muse).
- **Backend, Infra & AI (`apps/api/`, `infra/`)**: `@EXUGEM`.
- **Shared Contracts (`spec.md`, `GLOSSARY.md`, `docs/adr/`)**: require both owners to review (`.github/CODEOWNERS`).
- **Branching**: never commit feature work directly to `main`. Use `feat/fe-*`, `feat/be-*`, or `prototype/*` branches (ideally separate git worktrees when two frontend agents work concurrently).
- **Claiming tickets**: before starting a ticket, verify its GitHub `Blocked by` dependencies are all closed, then comment/claim on the issue so parallel agents do not grab the same ticket.

## Coding Standards & Engineering Redlines (`spec.md` §6)

1. **Surface L1 / L2 / L3 & Shadows**: never put `flex: 1` directly on an inner wrapper inside `Surface L2`/`L3` when the parent has no explicit height (collapses to 2px under Yoga); never set `overflow: 'hidden'` on the outer shadow `View`.
2. **Opaque Overlays & Sheets**: drawers/sheets covering underlying lists or headers (`MaMaiSheet`, capsule seal/unseal sheets, conflict overlay) must use opaque or ultra-high-opacity backgrounds matching the theme to prevent underlying text ghosting.
3. **Keyboard & Composer (`apps/mobile/src/state/composer.ts`)**: use `android.softwareKeyboardLayoutMode: "resize"` with `react-native-keyboard-controller` (`imeHeight` / `imeProgress`); never stack multiple `KeyboardAvoidingView`s or manual `paddingBottom`.
4. **Bilateral Mediation Parity (`ADR-0002`)**: `/mediation` shares the main partner chat stream and must render full rich-media bubbles (images, audio, stickers, capsules) identically—never degrade to `[附件消息]`. Never expose typing/polishing indicators to the partner.
5. **3D Pipeline (`ADR-0004`)**: never strip UVs or re-bake with `Smart UV Project`; use `@gltf-transform/cli simplify` + `1024×1024 WebP`, `2400K` low-ambient lighting (no global ceiling fill light, no opaque plastic lampshade), `≤ 200 MiB` texture budget, and 30-slot shared photo wall cap.
6. **Privacy & Safety Isolation (`ADR-0003`, `ADR-0005`)**:
   - Unsealed or undelivered scheduled capsules must have body, transcript, and audio URL stripped server-side and hidden client-side.
   - Safety events (self-harm/violence) stay strictly isolated to the triggering user's MaMai session—never notify the partner, write memory, or show the conflict overlay.
   - Never expose vocal emotion tags to the partner UI; never output numeric relationship scores/percentages.
   - Never commit `.env*`, secrets, or `.jks` signing keys.

## Verification Commands

- **Mobile (`apps/mobile/`)**:
  - `npm run typecheck` (`tsc --noEmit`)
  - `npm test` (`cross-env TZ=Asia/Shanghai jest` — `TZ=Asia/Shanghai` is mandatory for date/time formatting tests)
- **API (`apps/api/`)**:
  - `python -m unittest discover -s tests -v`
