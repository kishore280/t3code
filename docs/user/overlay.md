# Stealth overlay (unofficial fork)

This fork adds an overlay mode to the desktop app. The main window becomes a small panel that stays on top, can fade, can ignore the mouse, and can be hidden with a hotkey.

## What it does

| Feature | Windows | macOS | Linux |
| --- | --- | --- | --- |
| Hidden from screen capture and screen sharing (`setContentProtection`) | Yes | Yes | **No** (the call does nothing) |
| Always on top, over full-screen apps | Yes | Yes | Depends on the window manager |
| Hidden from the taskbar | Yes | No (Dock icon stays) | Yes |
| Click-through that still forwards mouse moves | Yes | Yes | No forwarding |

It does **not** hide the app from software that lists running programs, and it does not hide anything from a person who watches you. Many interviews, exams and workplaces ban hidden AI help. Check the rules before you use it.

## Hotkeys

`Ctrl` is `Command` on macOS.

| Keys | Action |
| --- | --- |
| `Ctrl+\` | Hide or show the window (shows without taking focus) |
| `Ctrl+M` | Click-through on or off |
| `Ctrl+Shift+\` | Capture protection on or off (for debugging) |
| `Ctrl+Alt+Up` / `Ctrl+Alt+Down` | More or less opaque |
| `Ctrl+Arrow keys` | Move the window by 40 px |

If another app already owns a hotkey, the overlay skips it and writes a line to the log. Change keys in the config file.

## Settings file

Create `overlay.json` in the app state folder (the folder that holds `settings.json`). All fields are optional.

```json
{
  "enabled": true,
  "contentProtection": true,
  "alwaysOnTop": true,
  "hideFromTaskbar": true,
  "startClickThrough": false,
  "opacity": 0.92,
  "moveStepPx": 40,
  "shortcuts": { "toggleVisibility": "Alt+H" }
}
```

Set `"enabled": false` to turn the overlay off. The app reads the file at window creation, so restart the app after a change. If click-through is on and you cannot click the window, press the click-through hotkey.

## Code

- `apps/desktop/src/window/StealthOverlay.ts` holds the overlay. It has no Electron import, so tests can use a fake window.
- `apps/desktop/src/window/DesktopWindow.ts` calls it once after the main window is created. If the overlay throws, the window still opens.

## Unofficial fork notice

This project is an unofficial fork of T3 Code. It is not affiliated with, endorsed by, or maintained by T3 Tools, Inc. T3 Code, its logo and its icons belong to T3 Tools, Inc. Read `TRADEMARK.md`. Before you share a build, replace the name, logos and icons with your own, and change the update settings: a packaged build uses the official update feed, which would replace this fork with the official app.
