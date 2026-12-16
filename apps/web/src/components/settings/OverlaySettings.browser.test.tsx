import { RegistryProvider } from "@effect/atom-react";
import type { DesktopOverlaySettings, DesktopOverlayState } from "@t3tools/contracts";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import { act, render } from "../../../test/render";
import { OverlaySettings } from "./OverlaySettings";

import "~/index.css";

const defaults: DesktopOverlaySettings = {
  enabled: true,
  contentProtection: true,
  alwaysOnTop: true,
  visibleOnAllWorkspaces: true,
  hideFromTaskbar: true,
  startClickThrough: false,
  opacity: 0.92,
  moveStepPx: 40,
  shortcuts: {
    toggleVisibility: "Control+\\",
    toggleClickThrough: "Control+M",
    toggleProtection: "Control+Shift+\\",
    opacityUp: "Control+Alt+Up",
    opacityDown: "Control+Alt+Down",
    moveUp: "Control+Up",
    moveDown: "Control+Down",
    moveLeft: "Control+Left",
    moveRight: "Control+Right",
  },
};

function makeState(overrides: Partial<DesktopOverlayState> = {}): DesktopOverlayState {
  const settings = overrides.settings ?? defaults;
  return {
    platform: "win32",
    settings,
    defaults,
    status: "active",
    error: null,
    support: { contentProtection: true, hideFromTaskbar: true, clickThroughForward: true, notes: [] },
    shortcuts: (Object.keys(settings.shortcuts) as Array<keyof typeof settings.shortcuts>).map((action) => ({
      action,
      accelerator: settings.shortcuts[action],
      registered: true,
    })),
    live: { visible: true, clickThrough: false, protectedFromCapture: true, opacity: 0.92 },
    ...overrides,
  };
}

const bridge = {
  getOverlayState: vi.fn<() => Promise<DesktopOverlayState>>(),
  setOverlaySettings: vi.fn<(settings: DesktopOverlaySettings) => Promise<DesktopOverlayState>>(),
  runOverlayAction: vi.fn<(action: string) => Promise<DesktopOverlayState>>(),
};

beforeEach(() => {
  bridge.getOverlayState.mockReset().mockResolvedValue(makeState());
  bridge.setOverlaySettings.mockReset().mockImplementation(async (settings) => makeState({ settings }));
  bridge.runOverlayAction.mockReset().mockResolvedValue(makeState());
  Object.defineProperty(window, "desktopBridge", { value: bridge, configurable: true });
});

afterEach(() => {
  Reflect.deleteProperty(window, "desktopBridge");
});

const panel = () => (
  <RegistryProvider>
    <OverlaySettings />
  </RegistryProvider>
);

it("tells a browser user that the page needs the desktop app", async () => {
  Reflect.deleteProperty(window, "desktopBridge");
  await using screen = await render(panel());
  await expect.element(screen.getByText("Desktop app only")).toBeVisible();
});

it("shows the live status, every switch and all nine hotkeys", async () => {
  await using screen = await render(panel());
  await expect.element(screen.getByText("Active", { exact: true })).toBeVisible();
  for (const name of [
    "Enable overlay",
    "Hide from screen capture",
    "Always on top",
    "Show on every desktop",
    "Hide from taskbar",
    "Start click-through",
  ]) {
    await expect.element(screen.getByRole("switch", { name })).toBeVisible();
  }
  for (const name of [
    "Hide or show the window",
    "Click-through on or off",
    "Capture protection on or off",
    "More opaque",
    "More transparent",
    "Move up",
    "Move down",
    "Move left",
    "Move right",
  ]) {
    await expect.element(screen.getByRole("textbox", { name })).toBeVisible();
  }
  await expect.element(screen.getByText(/Capture protection: on/)).toBeVisible();
});

it("saves the whole settings object when a switch changes", async () => {
  await using screen = await render(panel());
  await userEvent.click(screen.getByRole("switch", { name: "Hide from screen capture" }));
  await vi.waitFor(() => expect(bridge.setOverlaySettings).toHaveBeenCalledTimes(1));
  expect(bridge.setOverlaySettings).toHaveBeenCalledWith({ ...defaults, contentProtection: false });
});

it("shows a failure and its reason instead of hiding it", async () => {
  bridge.getOverlayState.mockResolvedValue(
    makeState({ status: "failed", error: "Overlay failed to start: not supported here", live: null, shortcuts: [] }),
  );
  await using screen = await render(panel());
  await expect.element(screen.getByText("Not working")).toBeVisible();
  await expect.element(screen.getByText(/not supported here/)).toBeVisible();
});

it("says plainly when capture protection does nothing on this system", async () => {
  const note = "Capture protection has no effect on this platform: screen capture can still see the window.";
  bridge.getOverlayState.mockResolvedValue(
    makeState({
      platform: "linux",
      support: { contentProtection: false, hideFromTaskbar: true, clickThroughForward: false, notes: [note] },
    }),
  );
  await using screen = await render(panel());
  await expect.element(screen.getByText(note)).toBeVisible();
  await expect.element(screen.getByText("Not supported on this system.")).toBeVisible();
});

it("disables the taskbar switch where the system cannot do it", async () => {
  bridge.getOverlayState.mockResolvedValue(
    makeState({
      platform: "darwin",
      support: { contentProtection: true, hideFromTaskbar: false, clickThroughForward: true, notes: [] },
    }),
  );
  await using screen = await render(panel());
  await expect.element(screen.getByRole("switch", { name: "Hide from taskbar" })).toBeDisabled();
});

it("marks a hotkey that another app owns", async () => {
  const state = makeState();
  bridge.getOverlayState.mockResolvedValue({
    ...state,
    shortcuts: state.shortcuts.map((entry) =>
      entry.action === "toggleClickThrough" ? { ...entry, registered: false } : entry,
    ),
  });
  await using screen = await render(panel());
  await expect.element(screen.getByText(/Not registered: another app uses this key/)).toBeVisible();
});

it("saves a changed hotkey when the field loses focus", async () => {
  await using screen = await render(panel());
  const field = screen.getByRole("textbox", { name: "Hide or show the window" });
  await userEvent.clear(field);
  await userEvent.type(field, "Alt+H");
  await userEvent.tab();
  await vi.waitFor(() => expect(bridge.setOverlaySettings).toHaveBeenCalledTimes(1));
  expect(bridge.setOverlaySettings.mock.calls[0]?.[0].shortcuts.toggleVisibility).toBe("Alt+H");
});

it("saves opacity as a fraction", async () => {
  await using screen = await render(panel());
  const field = screen.getByRole("spinbutton", { name: "Opacity percent" });
  await userEvent.clear(field);
  await userEvent.type(field, "50");
  await userEvent.tab();
  await vi.waitFor(() => expect(bridge.setOverlaySettings).toHaveBeenCalledTimes(1));
  expect(bridge.setOverlaySettings.mock.calls[0]?.[0].opacity).toBe(0.5);
});

it("runs a hotkey action from its Test button", async () => {
  await using screen = await render(panel());
  await userEvent.click(screen.getByRole("button", { name: "Test" }).first());
  await vi.waitFor(() => expect(bridge.runOverlayAction).toHaveBeenCalled());
});

it("undoes a hide test after two seconds", async () => {
  vi.useFakeTimers({ toFake: ["setTimeout"] });
  try {
    await using screen = await render(panel());
    await userEvent.click(screen.getByRole("button", { name: "Test (2 s)" }).first());
    await vi.waitFor(() => expect(bridge.runOverlayAction).toHaveBeenCalledTimes(1));
    expect(bridge.runOverlayAction).toHaveBeenLastCalledWith("toggleVisibility");
    await act(async () => void vi.advanceTimersByTime(2100));
    await vi.waitFor(() => expect(bridge.runOverlayAction).toHaveBeenCalledTimes(2));
    expect(bridge.runOverlayAction).toHaveBeenLastCalledWith("toggleVisibility");
  } finally {
    vi.useRealTimers();
  }
});

it("restores the default settings", async () => {
  bridge.getOverlayState.mockResolvedValue(makeState({ settings: { ...defaults, opacity: 0.4 } }));
  await using screen = await render(panel());
  await userEvent.click(screen.getByRole("button", { name: "Reset" }));
  await vi.waitFor(() => expect(bridge.setOverlaySettings).toHaveBeenCalledWith(defaults));
  void page;
});
