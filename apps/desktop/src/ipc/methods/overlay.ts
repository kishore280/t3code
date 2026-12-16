import {
  DesktopOverlaySettingsSchema,
  DesktopOverlayShortcutActionSchema,
  DesktopOverlayStateSchema,
} from "@t3tools/contracts";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";

import * as DesktopOverlay from "../../window/DesktopOverlay.ts";
import * as IpcChannels from "../channels.ts";
import * as DesktopIpc from "../DesktopIpc.ts";

export const getOverlayState = DesktopIpc.makeIpcMethod({
  channel: IpcChannels.GET_OVERLAY_STATE_CHANNEL,
  payload: Schema.Void,
  result: DesktopOverlayStateSchema,
  handler: Effect.fn("desktop.ipc.overlay.getState")(function* () {
    const overlay = yield* DesktopOverlay.DesktopOverlay;
    return yield* overlay.getState;
  }),
});

export const setOverlaySettings = DesktopIpc.makeIpcMethod({
  channel: IpcChannels.SET_OVERLAY_SETTINGS_CHANNEL,
  payload: DesktopOverlaySettingsSchema,
  result: DesktopOverlayStateSchema,
  handler: Effect.fn("desktop.ipc.overlay.setSettings")(function* (settings) {
    const overlay = yield* DesktopOverlay.DesktopOverlay;
    return yield* overlay.update(settings);
  }),
});

export const runOverlayAction = DesktopIpc.makeIpcMethod({
  channel: IpcChannels.RUN_OVERLAY_ACTION_CHANNEL,
  payload: DesktopOverlayShortcutActionSchema,
  result: DesktopOverlayStateSchema,
  handler: Effect.fn("desktop.ipc.overlay.run")(function* (action) {
    const overlay = yield* DesktopOverlay.DesktopOverlay;
    return yield* overlay.run(action);
  }),
});
