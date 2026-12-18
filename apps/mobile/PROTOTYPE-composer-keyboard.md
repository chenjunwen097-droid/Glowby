# PROTOTYPE #7 — 输入栏键盘衔接（holdSlot）与 3/2 区录音手势

抛弃式原型，分支 `prototype/composer-keyboard`，**不合入 main**。
路由：`app/prototype/composer-keyboard.tsx`；纯逻辑：`src/prototype/composerKeyboard.ts`；
单测：`tests/composerKeyboardPrototype.test.ts`。

## 启动（单命令）

```bash
cd apps/mobile
npm install
npm run prototype:composer   # = expo start --android
```

App 打开后进入深链 `timemate://prototype/composer-keyboard`
（或在 Expo Go / dev client 里打开该路由）。注意：`react-native-keyboard-controller`
含原生代码，Expo Go 可能不含该模块；若报错，用 dev build：
`npx expo run:android` 后再打开同一深链。

## 参数（`PROTOTYPE_PARAMS`，真机结论请对照记录）

| 参数 | 值 | 来源 |
| --- | --- | --- |
| imeShowProgressThreshold | 0.99 | spec.md §2.5 |
| fallbackPanelHeight | 300dp | 原型假设，待真机校准 |
| min/maxKeyboardHeight | 180 / 480dp | 原型假设（持久化合理性窗口） |
| voiceSlideUpThreshold | 56dp | 原型假设，待真机校准 |
| voiceMinDurationMs | 300ms | 原型假设，待真机校准 |
| panelExpandMs / panelCrossfadeMs | 250 / 180ms | spec.md §2.5（本原型未做展开动画，instantSwap 直切） |

## Android 真机/模拟器验证清单（逐项记录读数）

界面顶部读数区实时显示 mode/holdSlot/instantSwap、imeHeight、imeProgress、
persisted、panelHeight、slotHeight、voice zone/dx/dy/absoluteX；下方日志记录每次派发。

1. **首次键盘高度持久化**：清持久化高度 → 点输入框升键盘 → 记录 imeHeight、
   日志 `SecureStore persist keyboardHeight=` 数值；杀进程重开进路由，
   记录 `SecureStore load` 的 parsed 是否一致。
2. **面板等高**：键盘升起状态点 Emoji → 面板应瞬间等高替换（instantSwap=true），
   输入栏不跳动；记录 panelHeight 与上一步 imeHeight 差值（目标 0dp）。
   Emoji ↔ 工具互切同样记录。
3. **holdSlot 防闪断**：Emoji 面板状态点输入框 → 应看到 holdSlot 占位随键盘
   升起收缩、输入栏不先塌陷再弹起；记录日志中 `PRESS_INPUT`（holdSlot=emoji）
   到 `KEYBOARD_SHOW`（holdSlot=null）的 imeProgress/imeHeight，以及肉眼是否闪断。
   工具面板重复一次。快速连点 Emoji/输入框 5 次，记录是否卡死或状态错乱。
4. **系统收键盘**：键盘升起时按系统返回/下滑收键盘 → mode 应回 none
   （日志 KEYBOARD_HIDE），再点输入框能正常升起。
5. **3 区手势**（完整版）：点语音 → 按住说话：①原地松手 → send_voice；
   ②上滑至左半屏松手 → cancel；③上滑至右半屏松手 → transcribe；
   ④轻点即松（<300ms）→ too_short。每项记录 zone 高亮是否跟手、
   dy 达到多少时 zone 切换、absoluteX 分界是否符合直觉
   （spec 按屏幕半区分界，issue 措辞为左/右上滑——请判定哪种更顺手）。
6. **2 区手势**（简化版）：切简化版 → 按住：①原地松手 → transcribe；
   ②任意位置上滑松手 → cancel。记录同上。
7. **手势冲突**：录音浮层显示时另一指触屏、或上滑到屏幕边缘松手、
   或按住后系统来电/切后台再回来，记录状态是否残留 active。
8. **不同键盘**：换输入法（如 Gboard / 系统键盘）或开/关键盘工具栏后重复 1–3，
   记录 persisted 是否更新、等高差值。

## 已知边界

- 录音为模拟：只验证手势状态机与浮层跟手，不录真实音频、不接后端。
- 「模拟 imeProgress」按钮只喂同一派发门控供 Web/无键盘环境看逻辑，
  **不是真机证据**。
- Web 导出只能证明布局，证明不了 IME 衔接与手势跟手。
