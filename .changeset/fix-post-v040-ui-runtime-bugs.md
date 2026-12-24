---
"@open-codesign/desktop": patch
---

Fix post-v0.4.0 real-machine UI and IPC bugs: keep inline permission/clarification cards scrolled into view, preserve pre-edit tweak baselines across auto-save so Reset stays enabled, avoid flagging recovered turns as "Needs attention" in WorkingCard, exclude fully transparent colors (`rgba(0,0,0,0)`, etc.) from the page palette HUD, and bind the sender BrowserWindow as parent for Design System Library open/save dialogs.
