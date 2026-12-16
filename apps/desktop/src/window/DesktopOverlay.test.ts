import { describe, expect, it } from "vite-plus/test";
import * as Effect from "effect/Effect";

import { makeOverlayService } from "./DesktopOverlay.ts";
import { defaultStealthConfig } from "./StealthOverlay.ts";
import { makeFakeShortcuts, makeFakeWindow } from "./overlayTestKit.ts";

const platform = "win32" as const;

function build(options: { refuse?: ReadonlyArray<string>; enabled?: boolean; error?: string | null } = {}) {
  const shortcuts = makeFakeShortcuts(options.refuse);
  const saved: Array<unknown> = [];
  const service = Effect.runSync(
    makeOverlayService({
      platform,
      initialSettings: { ...defaultStealthConfig(platform), enabled: options.enabled ?? true },
      initialError: options.error ?? null,
      shortcuts: shortcuts.registry,
      persist: (settings) => Effect.sync(() => void saved.push(settings)),
    }),
  );
  return { service, shortcuts, saved };
}

describe("DesktopOverlay service", () => {
  it("waits for a window, then reports active with all hotkeys registered", () => {
    const { service } = build();
    expect(Effect.runSync(service.getState).status).toBe("waiting");
    const { window } = makeFakeWindow();
    Effect.runSync(service.attach(window));
    const state = Effect.runSync(service.getState);
    expect(state.status).toBe("active");
    expect(state.error).toBeNull();
    expect(state.shortcuts).toHaveLength(9);
    expect(state.shortcuts.every((entry) => entry.registered)).toBe(true);
    expect(state.live).toMatchObject({ visible: true, clickThrough: false, protectedFromCapture: true });
  });

  it("reports disabled and applies nothing when the overlay is off", () => {
    const { service } = build({ enabled: false });
    const { window } = makeFakeWindow();
    Effect.runSync(service.attach(window));
    expect(Effect.runSync(service.getState).status).toBe("disabled");
    expect(window.setContentProtection).not.toHaveBeenCalled();
  });

  it("shows a failure instead of hiding it when the window rejects a setting", () => {
    const { service } = build();
    const { window } = makeFakeWindow();
    window.setContentProtection.mockImplementation(() => {
      throw new Error("not supported here");
    });
    Effect.runSync(service.attach(window));
    const state = Effect.runSync(service.getState);
    expect(state.status).toBe("failed");
    expect(state.error).toContain("not supported here");
    expect(state.live).toBeNull();
  });

  it("stays active but names hotkeys that another app owns", () => {
    const toggle = defaultStealthConfig(platform).shortcuts.toggleVisibility;
    const { service } = build({ refuse: [toggle] });
    Effect.runSync(service.attach(makeFakeWindow().window));
    const state = Effect.runSync(service.getState);
    expect(state.status).toBe("active");
    expect(state.error).toContain(toggle);
    expect(state.shortcuts.find((entry) => entry.action === "toggleVisibility")?.registered).toBe(false);
  });

  it("saves new settings, applies them to the live window and clears old errors", () => {
    const { service, saved, shortcuts } = build({ error: "old problem" });
    const { window } = makeFakeWindow();
    Effect.runSync(service.attach(window));
    const state = Effect.runSync(
      service.update({
        ...defaultStealthConfig(platform),
        opacity: 0.5,
        contentProtection: false,
        shortcuts: { ...defaultStealthConfig(platform).shortcuts, toggleVisibility: "Alt+H" },
      }),
    );
    expect(saved).toHaveLength(1);
    expect(window.setOpacity).toHaveBeenLastCalledWith(0.5);
    expect(window.setContentProtection).toHaveBeenLastCalledWith(false);
    expect(state.error).toBeNull();
    expect(shortcuts.handlers.has("Alt+H")).toBe(true);
    expect(shortcuts.handlers.has(defaultStealthConfig(platform).shortcuts.toggleVisibility)).toBe(false);
  });

  it("clamps what the screen sends", () => {
    const { service } = build();
    const state = Effect.runSync(service.update({ ...defaultStealthConfig(platform), opacity: 9, moveStepPx: 0 }));
    expect(state.settings).toMatchObject({ opacity: 1, moveStepPx: 5 });
  });

  it("turning the overlay off releases the hotkeys, and turning it on brings them back", () => {
    const { service, shortcuts } = build();
    Effect.runSync(service.attach(makeFakeWindow().window));
    expect(shortcuts.handlers.size).toBe(9);
    expect(Effect.runSync(service.update({ ...defaultStealthConfig(platform), enabled: false })).status).toBe("disabled");
    expect(shortcuts.handlers.size).toBe(0);
    expect(Effect.runSync(service.update(defaultStealthConfig(platform))).status).toBe("active");
    expect(shortcuts.handlers.size).toBe(9);
  });

  it("runs an action from the settings screen", () => {
    const { service } = build();
    const { window } = makeFakeWindow();
    Effect.runSync(service.attach(window));
    const state = Effect.runSync(service.run("toggleClickThrough"));
    expect(state.live?.clickThrough).toBe(true);
  });

  it("keeps a startup read error visible", () => {
    const { service } = build({ error: "overlay.json could not be read" });
    expect(Effect.runSync(service.getState).error).toContain("could not be read");
  });
});
