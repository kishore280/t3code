import type {
  DesktopOverlaySettings,
  DesktopOverlayShortcutAction,
  DesktopOverlayState,
} from "@t3tools/contracts";

// Capture protection works on Windows and macOS only. Linux ignores the call.

export type StealthConfig = DesktopOverlaySettings;

export const MIN_OPACITY = 0.2;
export const MAX_OPACITY = 1;
export const OPACITY_STEP = 0.1;
export const SHORTCUT_ACTIONS: ReadonlyArray<DesktopOverlayShortcutAction> = [
  "toggleVisibility",
  "toggleClickThrough",
  "toggleProtection",
  "opacityUp",
  "opacityDown",
  "moveUp",
  "moveDown",
  "moveLeft",
  "moveRight",
];

export function defaultShortcuts(platform: NodeJS.Platform): StealthConfig["shortcuts"] {
  const mod = platform === "darwin" ? "Command" : "Control";
  return {
    toggleVisibility: `${mod}+\\`,
    toggleClickThrough: `${mod}+M`,
    toggleProtection: `${mod}+Shift+\\`,
    opacityUp: `${mod}+Alt+Up`,
    opacityDown: `${mod}+Alt+Down`,
    moveUp: `${mod}+Up`,
    moveDown: `${mod}+Down`,
    moveLeft: `${mod}+Left`,
    moveRight: `${mod}+Right`,
  };
}

export function defaultStealthConfig(platform: NodeJS.Platform): StealthConfig {
  return {
    enabled: true,
    contentProtection: true,
    alwaysOnTop: true,
    visibleOnAllWorkspaces: true,
    hideFromTaskbar: true,
    startClickThrough: false,
    opacity: 0.92,
    moveStepPx: 40,
    shortcuts: defaultShortcuts(platform),
  };
}

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));
const round2 = (value: number) => Math.round(value * 100) / 100;

/** Clamps numbers and fills blank shortcuts from the defaults. */
export function normalizeStealthConfig(
  input: StealthConfig,
  platform: NodeJS.Platform,
): StealthConfig {
  const defaults = defaultStealthConfig(platform);
  const shortcuts = { ...defaults.shortcuts };
  for (const action of SHORTCUT_ACTIONS) {
    const candidate = input.shortcuts[action]?.trim();
    if (candidate) shortcuts[action] = candidate;
  }
  const finite = (value: number, fallback: number) => (Number.isFinite(value) ? value : fallback);
  return {
    ...input,
    opacity: round2(clamp(finite(input.opacity, defaults.opacity), MIN_OPACITY, MAX_OPACITY)),
    moveStepPx: clamp(Math.round(finite(input.moveStepPx, defaults.moveStepPx)), 5, 400),
    shortcuts,
  };
}

export type StealthSupport = DesktopOverlayState["support"];

/** What each feature really does on this platform. */
export function describeStealthSupport(platform: NodeJS.Platform): StealthSupport {
  const notes: Array<string> = [];
  const contentProtection = platform === "win32" || platform === "darwin";
  if (!contentProtection) {
    notes.push(
      "Capture protection has no effect on this platform: screen capture can still see the window.",
    );
  }
  const hideFromTaskbar = platform === "win32" || platform === "linux";
  if (!hideFromTaskbar) notes.push("Hide from taskbar is not applied on macOS: the Dock icon stays.");
  if (platform === "linux") notes.push("Click-through cannot forward mouse moves on Linux.");
  return { contentProtection, hideFromTaskbar, clickThroughForward: platform !== "linux", notes };
}

/** The part of Electron.BrowserWindow that the overlay uses. */
export interface OverlayWindow {
  isDestroyed(): boolean;
  isVisible(): boolean;
  showInactive(): void;
  hide(): void;
  setContentProtection(enable: boolean): void;
  setOpacity(opacity: number): void;
  setAlwaysOnTop(flag: boolean, level?: "screen-saver", relativeLevel?: number): void;
  setVisibleOnAllWorkspaces(visible: boolean, options?: { visibleOnFullScreen?: boolean }): void;
  setSkipTaskbar(skip: boolean): void;
  setIgnoreMouseEvents(ignore: boolean, options?: { forward?: boolean }): void;
  getPosition(): number[];
  setPosition(x: number, y: number): void;
  on(event: "closed", listener: () => void): unknown;
}

export interface ShortcutRegistry {
  register(accelerator: string, callback: () => void): boolean;
  unregister(accelerator: string): void;
  isRegistered(accelerator: string): boolean;
}

export interface StealthShortcutStatus {
  readonly action: DesktopOverlayShortcutAction;
  readonly accelerator: string;
  readonly registered: boolean;
}

export interface StealthOverlayHandle {
  readonly live: () => NonNullable<DesktopOverlayState["live"]>;
  readonly shortcuts: ReadonlyArray<StealthShortcutStatus>;
  readonly trigger: (action: DesktopOverlayShortcutAction) => void;
  readonly dispose: () => void;
}

export interface InstallStealthOverlayInput {
  readonly window: OverlayWindow;
  readonly config: StealthConfig;
  readonly platform: NodeJS.Platform;
  readonly shortcuts: ShortcutRegistry;
  readonly log?: (message: string) => void;
}

export function installStealthOverlay(input: InstallStealthOverlayInput): StealthOverlayHandle {
  const { window, config, platform, shortcuts: registry } = input;
  const log = input.log ?? (() => undefined);
  const support = describeStealthSupport(platform);
  for (const note of support.notes) log(note);

  let clickThrough = config.startClickThrough;
  let protectedFromCapture = config.contentProtection;
  let opacity = config.opacity;
  const alive = () => !window.isDestroyed();

  const applyClickThrough = () => {
    if (!alive()) return;
    if (!clickThrough) window.setIgnoreMouseEvents(false);
    else
      window.setIgnoreMouseEvents(true, support.clickThroughForward ? { forward: true } : undefined);
  };

  window.setContentProtection(protectedFromCapture);
  window.setOpacity(opacity);
  window.setAlwaysOnTop(config.alwaysOnTop, config.alwaysOnTop ? "screen-saver" : undefined, 1);
  window.setVisibleOnAllWorkspaces(config.visibleOnAllWorkspaces, {
    visibleOnFullScreen: config.visibleOnAllWorkspaces,
  });
  if (support.hideFromTaskbar) window.setSkipTaskbar(config.hideFromTaskbar);
  applyClickThrough();

  const move = (dx: number, dy: number) => () => {
    if (!alive()) return;
    const [x = 0, y = 0] = window.getPosition();
    window.setPosition(x + dx * config.moveStepPx, y + dy * config.moveStepPx);
  };
  const fade = (delta: number) => () => {
    if (!alive()) return;
    opacity = round2(clamp(opacity + delta, MIN_OPACITY, MAX_OPACITY));
    window.setOpacity(opacity);
  };

  const handlers: Record<DesktopOverlayShortcutAction, () => void> = {
    toggleVisibility: () => {
      if (!alive()) return;
      if (window.isVisible()) window.hide();
      else window.showInactive();
    },
    toggleClickThrough: () => {
      clickThrough = !clickThrough;
      applyClickThrough();
    },
    toggleProtection: () => {
      if (!alive()) return;
      protectedFromCapture = !protectedFromCapture;
      window.setContentProtection(protectedFromCapture);
    },
    opacityUp: fade(OPACITY_STEP),
    opacityDown: fade(-OPACITY_STEP),
    moveUp: move(0, -1),
    moveDown: move(0, 1),
    moveLeft: move(-1, 0),
    moveRight: move(1, 0),
  };

  const registered: Array<string> = [];
  const shortcuts: Array<StealthShortcutStatus> = SHORTCUT_ACTIONS.map((action) => {
    const accelerator = config.shortcuts[action];
    let ok = false;
    try {
      ok = registry.register(accelerator, handlers[action]);
    } catch {
      ok = false;
    }
    if (ok) registered.push(accelerator);
    else log(`Could not register overlay shortcut ${accelerator}`);
    return { action, accelerator, registered: ok };
  });

  let disposed = false;
  const dispose = () => {
    if (disposed) return;
    disposed = true;
    for (const accelerator of registered) {
      try {
        registry.unregister(accelerator);
      } catch {
        // Already released.
      }
    }
  };
  window.on("closed", dispose);

  return {
    live: () => ({
      visible: alive() ? window.isVisible() : false,
      clickThrough,
      protectedFromCapture,
      opacity,
    }),
    shortcuts,
    trigger: (action) => handlers[action](),
    dispose,
  };
}
