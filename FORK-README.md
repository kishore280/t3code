# Stealth overlay fork (unofficial)

An unofficial fork of T3 Code (MIT licensed). It is not affiliated with, endorsed by, or maintained by T3 Tools, Inc. Replace the T3 name, logos and icons before you share a build (see TRADEMARK.md).

## What this fork adds

- A stealth overlay for the desktop window: hidden from screen capture (Windows and macOS only), always on top, hidden from the taskbar, click-through, adjustable opacity, and global hotkeys.
- An **Overlay** page in Settings with every option, a live status panel, hotkey status, and Test buttons. A failure is shown there and is never silent.
- Chat, threads, Antigravity, Claude Code, Codex and ACP agents come unchanged from T3 Code.

Read `docs/user/overlay.md` for the options and hotkeys.

## Run it

1. Install Node 26.14.0 and pnpm 12.26.0.
2. `pnpm install`
3. `pnpm dev:desktop`
4. Open Settings, then Overlay.

## Tests added

- `apps/desktop/src/window/StealthOverlay.test.ts` and `DesktopOverlay.test.ts` (23 tests)
- `apps/web/src/components/settings/OverlaySettings.browser.test.tsx` (12 tests, real Chrome)

## Known limits

- Capture protection does nothing on Linux.
- It does not hide the app from software that lists running programs.
- The repo's style linter reports a few rule violations in the new test files and the settings page (Effect.runSync in tests, hooks in the browser test, useCallback). They do not change behavior.
- The full desktop app was not launched here, only the pieces and the settings page.

## Installing next to the original T3 Code

This fork has its own identity, so both apps can be installed and run at the same time:

| | Original T3 Code | This fork |
| --- | --- | --- |
| App ID | `com.t3tools.t3code` | `com.stealthfork.desktop` |
| Name | T3 Code | Stealth Fork |
| Data folder | `~/.t3` | `~/.stealthfork` (set `T3CODE_HOME` to change) |
| Profile folder | `t3code-v2` | `stealthfork-v2` |
| Update feed | official | none (no `publish` entry in the build) |

The fork no longer copies the original's Windows credential keys. Running from source with `pnpm dev:desktop` already used separate dev folders.
