# PROTO-02: 3D Immersive Room Whitebox, WebGL2 Lighting & Chunked Base64 Bridge

> **Throwaway prototype** on branch `prototype/room-3d` (do **not** merge into `main`).
> Primary source for Issue `#19` and implementation input for Issue `#20` (`FE-11`).

## Question Settled

Can we author a watertight, critique-clean procedural whitebox `immersive-room.glb` with **Sculta** containing all `spec.md` §1.1 interactive node prefixes (including 30 individually hinged `PolaroidPhoto_01..30` slots), transfer it across a **`786,432`-char / `589,824`-byte chunked Base64 Bridge**, render it in **Three.js WebGL2** with **ADR-0004 `2400K` low-ambient lighting** (no ceiling fill, `HemisphereLight = 0.08`, `envIntensity = 0.28`, translucent honey-amber shade shader, Contact AO, single-frame static `PCFSoftShadowMap`, `Selective Warm Bloom`), raycast-hit every node family, stay within the `≤ 200 MiB` VRAM budget (`< 30 MiB` photo wall delta), and cleanly release GPU resources on `dispose()`?

## One-Command Run

```bash
node apps/mobile/prototypes/room-3d/serve.mjs
# Open http://127.0.0.1:4173/ (append ?hud=0 to hide HUD)
```

Headless Chrome WebGL2 verification (captures `shots/*.png` + `shots/verify-report.json`):

```bash
node apps/mobile/prototypes/room-3d/verify-headless.mjs
```

Rebuild Sculta whitebox GLB / dual-layer DoF window WebP:

```bash
sculta eval --scene --strict --out apps/mobile/prototypes/room-3d/assets/immersive-room.glb apps/mobile/prototypes/room-3d/room-whitebox.sculta
D:\Python\python.exe apps/mobile/prototypes/room-3d/generate-window-dof.py
```

## Liftable Modules (for FE-11 `#20`)

- `bridgeProtocol.ts` — pure TS chunked Base64 protocol (`589,824` raw bytes / `786,432` Base64 chars, FNV-1a verification), `resolveRoomNodeAction()`, and `estimateRoomVramBudget()`.
- `roomPrototypeConfig.ts` — `ROOM_CAMERA_FOV_DEG = 52`, 8 camera stations (`overview` + 7 stations), and 5 `ROOM_ATMOSPHERES` presets.
- `room-whitebox.sculta` — authoritative Sculta Z-up script (auto-converted by glTF to Three.js Y-up `x`=East, `y`=Up, `z`=South).

## Key Verified Findings & FE-11 Gotchas

1. **Sculta `rot()` & `pivot()` rules**: always call `rot()` centered at `(0,0,0)` *before* `move()`; always set `| pivot(...)` on animated parts (e.g., `PolaroidPhoto_01..30` hinges at each clothespin, `Hero_VinylPlayer_Platter` & `Hero_VinylPlayer_Label` at platter center).
2. **VRAM budget (30-slot photo wall)**:
   - `512×512` RGBA8 **with mipmaps**: **40.00 MiB** (exceeds `< 30 MiB` delta)
   - `512×512` RGBA8 **without mipmaps**: **30.00 MiB** (at limit, 0 headroom)
   - **`512×384` (4:3) without mipmaps**: **22.50 MiB** (recommended for FE-11)
   - Render back-note handwritten textures lazily **on click/flip only** and dispose on unflip/close.
3. **Expo SDK 58 `expo/dom` & `expo-file-system`**:
   - `expo/dom` peerDeps (`@expo/dom-webview`, `react-native-webview`, `react-dom`, `react-native-web`, `@expo/metro-runtime`) are **not** yet installed in `apps/mobile/package.json`.
   - Use SDK 58 `File.open(FileMode.ReadOnly)` → `handle.readBytes(589824)` for zero-padding Base64 chunks (`handle.close()` in `finally`).
4. **Exposure & portrait FOV**: keep `deskLampLight` around `4.4` (`decay: 2.0`) + `deskPoolFill = 2.1` + `exposure = 0.96` so the walnut desk does not clip to white under bloom (`threshold = 0.82`, `strength = 0.24`). Set `renderer.info.autoReset = false` and `reset()` before `composer.render()` to measure real draw calls/triangles across passes.
5. **Android real-device check still pending**: no `adb` device was attached in this environment (`NO_ADB`); run physical WebView load-time, FPS, and `dumpsys meminfo` check once `expo/dom` peerDeps are added in `FE-11`.
