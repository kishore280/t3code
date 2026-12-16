import { describe, expect, it, vi } from "vite-plus/test";

import {
  defaultStealthConfig,
  describeStealthSupport,
  installStealthOverlay,
  normalizeStealthConfig,
  type OverlayWindow,
} from "./StealthOverlay.ts";
import { makeFakeShortcuts, makeFakeWindow } from "./overlayTestKit.ts";

describe("normalizeStealthConfig", () => {
  it("uses Command on macOS and Control elsewhere", () => {
    expect(defaultStealthConfig("darwin").shortcuts.toggleVisibility).toBe("Command+\\");
    expect(defaultStealthConfig("linux").shortcuts.toggleVisibility).toBe("Control+\\");
  });

  it("clamps opacity and move step", () => {
    const base = defaultStealthConfig("win32");
    expect(normalizeStealthConfig({ ...base, opacity: 5, moveStepPx: 1 }, "win32")).toMatchObject({
      opacity: 1,
      moveStepPx: 5,
    });
    expect(normalizeStealthConfig({ ...base, opacity: 0 }, "win32").opacity).toBe(0.2);
    expect(normalizeStealthConfig({ ...base, opacity: Number.NaN }, "win32").opacity).toBe(0.92);
    expect(normalizeStealthConfig({ ...base, moveStepPx: 9999 }, "win32").moveStepPx).toBe(400);
  });

  it("trims shortcuts and refills blank ones from the defaults", () => {
    const base = defaultStealthConfig("win32");
    const config = normalizeStealthConfig(
      { ...base, shortcuts: { ...base.shortcuts, toggleVisibility: " Alt+H ", moveUp: "  " } },
      "win32",
    );
    expect(config.shortcuts.toggleVisibility).toBe("Alt+H");
    expect(config.shortcuts.moveUp).toBe("Control+Up");
  });
});

describe("describeStealthSupport", () => {
  it("says capture protection does nothing on Linux", () => {
    const linux = describeStealthSupport("linux");
    expect(linux.contentProtection).toBe(false);
    expect(linux.notes.join(" ")).toContain("no effect");
    expect(describeStealthSupport("win32").contentProtection).toBe(true);
    expect(describeStealthSupport("darwin").hideFromTaskbar).toBe(false);
  });
});

describe("installStealthOverlay", () => {
  const install = (
    window: OverlayWindow,
    platform: NodeJS.Platform = "win32",
    overrides: Partial<ReturnType<typeof defaultStealthConfig>> = {},
    shortcuts = makeFakeShortcuts(),
  ) => {
    const config = { ...defaultStealthConfig(platform), ...overrides };
    const handle = installStealthOverlay({ window, config, platform, shortcuts: shortcuts.registry });
    return { handle, shortcuts, config };
  };

  it("applies every window setting at start", () => {
    const { window } = makeFakeWindow();
    install(window);
    expect(window.setContentProtection).toHaveBeenCalledWith(true);
    expect(window.setOpacity).toHaveBeenCalledWith(0.92);
    expect(window.setAlwaysOnTop).toHaveBeenCalledWith(true, "screen-saver", 1);
    expect(window.setVisibleOnAllWorkspaces).toHaveBeenCalledWith(true, { visibleOnFullScreen: true });
    expect(window.setSkipTaskbar).toHaveBeenCalledWith(true);
    expect(window.setIgnoreMouseEvents).toHaveBeenCalledWith(false);
  });

  it("honours switches that are off", () => {
    const { window } = makeFakeWindow();
    install(window, "win32", {
      contentProtection: false,
      alwaysOnTop: false,
      visibleOnAllWorkspaces: false,
      hideFromTaskbar: false,
    });
    expect(window.setContentProtection).toHaveBeenCalledWith(false);
    expect(window.setAlwaysOnTop).toHaveBeenCalledWith(false, undefined, 1);
    expect(window.setVisibleOnAllWorkspaces).toHaveBeenCalledWith(false, { visibleOnFullScreen: false });
    expect(window.setSkipTaskbar).toHaveBeenCalledWith(false);
  });

  it("does not hide from the taskbar on macOS and does not forward clicks on Linux", () => {
    const mac = makeFakeWindow();
    install(mac.window, "darwin");
    expect(mac.window.setSkipTaskbar).not.toHaveBeenCalled();

    const linux = makeFakeWindow();
    install(linux.window, "linux", { startClickThrough: true });
    expect(linux.window.setIgnoreMouseEvents).toHaveBeenCalledWith(true, undefined);
  });

  it("toggles visibility without taking focus", () => {
    const { window } = makeFakeWindow();
    const { shortcuts, config } = install(window);
    shortcuts.handlers.get(config.shortcuts.toggleVisibility)?.();
    expect(window.hide).toHaveBeenCalledTimes(1);
    shortcuts.handlers.get(config.shortcuts.toggleVisibility)?.();
    expect(window.showInactive).toHaveBeenCalledTimes(1);
  });

  it("toggles click-through, forwarding mouse moves on Windows", () => {
    const { window } = makeFakeWindow();
    const { handle } = install(window);
    handle.trigger("toggleClickThrough");
    expect(window.setIgnoreMouseEvents).toHaveBeenLastCalledWith(true, { forward: true });
    expect(handle.live().clickThrough).toBe(true);
    handle.trigger("toggleClickThrough");
    expect(window.setIgnoreMouseEvents).toHaveBeenLastCalledWith(false);
    expect(handle.live().clickThrough).toBe(false);
  });

  it("changes opacity within limits", () => {
    const { window } = makeFakeWindow();
    const { handle } = install(window, "win32", { opacity: 0.3 });
    for (let i = 0; i < 5; i++) handle.trigger("opacityDown");
    expect(handle.live().opacity).toBe(0.2);
    for (let i = 0; i < 20; i++) handle.trigger("opacityUp");
    expect(handle.live().opacity).toBe(1);
  });

  it("moves the window by the configured step", () => {
    const { window } = makeFakeWindow({ position: [100, 100] });
    const { handle } = install(window, "win32", { moveStepPx: 25 });
    for (const action of ["moveRight", "moveDown", "moveLeft", "moveLeft", "moveUp"] as const) {
      handle.trigger(action);
    }
    expect(window.getPosition()).toEqual([75, 100]);
  });

  it("can switch capture protection off for debugging", () => {
    const { window } = makeFakeWindow();
    const { handle } = install(window);
    handle.trigger("toggleProtection");
    expect(window.setContentProtection).toHaveBeenLastCalledWith(false);
    expect(handle.live().protectedFromCapture).toBe(false);
  });

  it("reports hotkeys that the OS refused and still registers the rest", () => {
    const { window } = makeFakeWindow();
    const config = defaultStealthConfig("win32");
    const shortcuts = makeFakeShortcuts([config.shortcuts.toggleClickThrough]);
    const log = vi.fn();
    const handle = installStealthOverlay({ window, config, platform: "win32", shortcuts: shortcuts.registry, log });
    expect(handle.shortcuts.filter((entry) => !entry.registered).map((entry) => entry.action)).toEqual([
      "toggleClickThrough",
    ]);
    expect(shortcuts.handlers.has(config.shortcuts.toggleVisibility)).toBe(true);
    expect(log).toHaveBeenCalledWith(expect.stringContaining(config.shortcuts.toggleClickThrough));
  });

  it("releases every hotkey when the window closes and ignores later presses", () => {
    const { window, close } = makeFakeWindow();
    const { handle, shortcuts, config } = install(window);
    const toggle = shortcuts.handlers.get(config.shortcuts.toggleVisibility);
    close();
    expect(shortcuts.handlers.size).toBe(0);
    expect(() => toggle?.()).not.toThrow();
    expect(window.hide).not.toHaveBeenCalled();
    expect(handle.live().visible).toBe(false);
    handle.dispose();
    expect(shortcuts.registry.unregister).toHaveBeenCalledTimes(9);
  });
});
