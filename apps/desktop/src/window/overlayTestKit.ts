import { vi } from "vite-plus/test";

import type { OverlayWindow } from "./StealthOverlay.ts";

export function makeFakeWindow(initial: { visible?: boolean; position?: [number, number] } = {}) {
  let visible = initial.visible ?? true;
  let position = initial.position ?? [100, 100];
  let destroyed = false;
  let closed: (() => void) | undefined;
  const window = {
    isDestroyed: () => destroyed,
    isVisible: () => visible,
    showInactive: vi.fn(() => void (visible = true)),
    hide: vi.fn(() => void (visible = false)),
    setContentProtection: vi.fn(),
    setOpacity: vi.fn(),
    setAlwaysOnTop: vi.fn(),
    setVisibleOnAllWorkspaces: vi.fn(),
    setSkipTaskbar: vi.fn(),
    setIgnoreMouseEvents: vi.fn(),
    getPosition: () => position,
    setPosition: vi.fn((x: number, y: number) => void (position = [x, y])),
    on: vi.fn((_event: "closed", listener: () => void) => void (closed = listener)),
  } satisfies OverlayWindow;
  return {
    window,
    close: () => {
      destroyed = true;
      closed?.();
    },
  };
}

export function makeFakeShortcuts(refuse: ReadonlyArray<string> = []) {
  const handlers = new Map<string, () => void>();
  return {
    handlers,
    registry: {
      register: vi.fn((accelerator: string, callback: () => void) => {
        if (refuse.includes(accelerator)) return false;
        handlers.set(accelerator, callback);
        return true;
      }),
      unregister: vi.fn((accelerator: string) => void handlers.delete(accelerator)),
      isRegistered: (accelerator: string) => handlers.has(accelerator),
    },
  };
}
