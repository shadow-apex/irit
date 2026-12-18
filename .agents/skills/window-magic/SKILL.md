---
name: window-magic
description: >-
  Use this skill when the user asks you to move a window on their screen or resize it.
---

# Window Magic Skill

Windows are moved with Win32 calls (ctypes) — no PowerShell. Iris's own window is never targeted.
Every script prints one JSON line (`success`, `message`/`error`) and exits non-zero on failure.

## Commands (run from the repo root)

1. **Move the window the user focuses** (the script really counts down, then moves the focused window):
   `python tools/move_window.py active <X> <Y> --wait 5`
2. **Move by name** (exact exe name like `chrome`, otherwise a title fragment of >= 4 characters):
   `python tools/move_window.py "<Window Name>" <X> <Y>`
3. **Move + resize precisely:**
   `python tools/move_window.py "<Window Name>" <X> <Y> --width <W> --height <H>`
4. **Snap or resize state:**
   `python tools/window_manager.py snap --position left`

Negative coordinates are valid (monitors left of / above the primary one).
