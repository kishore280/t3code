import {
  DesktopOverlaySettingsSchema,
  type DesktopOverlaySettings,
  type DesktopOverlayShortcutAction,
  type DesktopOverlayState,
} from "@t3tools/contracts";
import { fromLenientJson } from "@t3tools/shared/schemaJson";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as Ref from "effect/Ref";
import * as Schema from "effect/Schema";
import * as Electron from "electron";

import * as DesktopEnvironment from "../app/DesktopEnvironment.ts";
import { makeComponentLogger } from "../app/DesktopObservability.ts";
import {
  defaultStealthConfig,
  describeStealthSupport,
  installStealthOverlay,
  normalizeStealthConfig,
  type OverlayWindow,
  type ShortcutRegistry,
  type StealthOverlayHandle,
} from "./StealthOverlay.ts";

const { logInfo, logWarning } = makeComponentLogger("desktop-overlay");

const OverlaySettingsJson = fromLenientJson(DesktopOverlaySettingsSchema);
const decodeOverlaySettings = Schema.decodeEffect(OverlaySettingsJson);
const encodeOverlaySettings = Schema.encodeEffect(OverlaySettingsJson);

export class DesktopOverlayWriteError extends Schema.TaggedError<DesktopOverlayWriteError>()(
  "DesktopOverlayWriteError",
  {
    path: Schema.String,
    cause: Schema.Defect(),
  },
) {
  override get message(): string {
    return `Overlay settings could not be saved to ${this.path}.`;
  }
}

export class DesktopOverlay extends Context.Service<
  DesktopOverlay,
  {
    readonly getState: Effect.Effect<DesktopOverlayState>;
    /** Applies the saved settings to the main window. It never fails: problems show up in the state. */
    readonly attach: (window: OverlayWindow) => Effect.Effect<void>;
    readonly update: (
      settings: DesktopOverlaySettings,
    ) => Effect.Effect<DesktopOverlayState, DesktopOverlayWriteError>;
    readonly run: (action: DesktopOverlayShortcutAction) => Effect.Effect<DesktopOverlayState>;
  }
>()("@t3tools/desktop/window/DesktopOverlay") {}

interface OverlayRuntime {
  readonly settings: DesktopOverlaySettings;
  readonly window: Option.Option<OverlayWindow>;
  readonly handle: Option.Option<StealthOverlayHandle>;
  readonly error: string | null;
}

const errorText = (cause: unknown) => (cause instanceof Error ? cause.message : String(cause));

export interface MakeOverlayOptions {
  readonly platform: NodeJS.Platform;
  readonly initialSettings: DesktopOverlaySettings;
  readonly initialError: string | null;
  readonly shortcuts: ShortcutRegistry;
  readonly persist: (settings: DesktopOverlaySettings) => Effect.Effect<void, DesktopOverlayWriteError>;
}

export const makeOverlayService = (options: MakeOverlayOptions) =>
  Effect.gen(function* () {
    const { platform } = options;
    const defaults = defaultStealthConfig(platform);
    const runtime = yield* Ref.make<OverlayRuntime>({
      settings: normalizeStealthConfig(options.initialSettings, platform),
      window: Option.none(),
      handle: Option.none(),
      error: options.initialError,
    });

    const toState = Effect.gen(function* () {
      const current = yield* Ref.get(runtime);
      const status: DesktopOverlayState["status"] = !current.settings.enabled
        ? "disabled"
        : Option.isSome(current.handle)
          ? "active"
          : Option.isNone(current.window) && current.error === null
            ? "waiting"
            : "failed";
      const shortcuts = Option.match(current.handle, {
        onNone: () => [],
        onSome: (handle) =>
          handle.shortcuts.map((entry) => ({
            ...entry,
            registered: entry.registered && isStillRegistered(options.shortcuts, entry.accelerator),
          })),
      });
      return {
        platform,
        settings: current.settings,
        defaults,
        status,
        error: current.error,
        support: describeStealthSupport(platform),
        shortcuts,
        live: Option.match(current.handle, { onNone: () => null, onSome: (handle) => handle.live() }),
      } satisfies DesktopOverlayState;
    });

    const apply = Effect.gen(function* () {
      const current = yield* Ref.get(runtime);
      Option.map(current.handle, (handle) => handle.dispose());
      if (!current.settings.enabled || Option.isNone(current.window)) {
        yield* Ref.update(runtime, (value) => ({ ...value, handle: Option.none() }));
        return;
      }
      const window = current.window.value;
      const installed = yield* Effect.try({
        try: () =>
          installStealthOverlay({
            window,
            config: current.settings,
            platform,
            shortcuts: options.shortcuts,
            log: (message) => Effect.runFork(logInfo(message)),
          }),
        catch: errorText,
      }).pipe(Effect.result);
      if (installed._tag === "Failure") {
        yield* logWarning("overlay failed to start", { message: installed.failure });
        yield* Ref.update(runtime, (value) => ({
          ...value,
          handle: Option.none(),
          error: `Overlay failed to start: ${installed.failure}`,
        }));
        return;
      }
      const failed = installed.success.shortcuts.filter((entry) => !entry.registered);
      yield* Ref.update(runtime, (value) => ({
        ...value,
        handle: Option.some(installed.success),
        error:
          failed.length === 0
            ? null
            : `These hotkeys are taken by another app: ${failed.map((entry) => entry.accelerator).join(", ")}`,
      }));
    });

    return DesktopOverlay.of({
      getState: toState,
      attach: (window) =>
        Ref.update(runtime, (value) => ({ ...value, window: Option.some(window) })).pipe(
          Effect.andThen(apply),
          Effect.andThen(toState.pipe(Effect.flatMap((state) => logInfo(`overlay ${state.status}`)))),
        ),
      update: (settings) =>
        Effect.gen(function* () {
          const normalized = normalizeStealthConfig(settings, platform);
          yield* options.persist(normalized);
          yield* Ref.update(runtime, (value) => ({ ...value, settings: normalized, error: null }));
          yield* apply;
          return yield* toState;
        }),
      run: (action) =>
        Effect.gen(function* () {
          const current = yield* Ref.get(runtime);
          Option.map(current.handle, (handle) => handle.trigger(action));
          return yield* toState;
        }),
    });
  });

function isStillRegistered(registry: ShortcutRegistry, accelerator: string): boolean {
  try {
    return registry.isRegistered(accelerator);
  } catch {
    return false;
  }
}

/** Real Electron shortcuts. Access is lazy so a missing API becomes a visible "failed" state. */
const electronShortcuts: ShortcutRegistry = {
  register: (accelerator, callback) => Electron.globalShortcut.register(accelerator, callback),
  unregister: (accelerator) => Electron.globalShortcut.unregister(accelerator),
  isRegistered: (accelerator) => Electron.globalShortcut.isRegistered(accelerator),
};

export const make = Effect.gen(function* () {
  const environment = yield* DesktopEnvironment.DesktopEnvironment;
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const settingsPath = path.join(environment.stateDir, "overlay.json");
  const defaults = defaultStealthConfig(environment.platform);

  const loaded = yield* fileSystem.readFileString(settingsPath).pipe(
    Effect.flatMap(decodeOverlaySettings),
    Effect.map((settings) => ({ settings, error: null as string | null })),
    Effect.catch((cause) =>
      Effect.succeed({
        settings: defaults,
        error:
          typeof cause === "object" && cause !== null && "reason" in cause && (cause as { reason: { _tag?: string } }).reason._tag === "NotFound"
            ? null
            : `overlay.json could not be read, so the defaults are in use: ${errorText(cause)}`,
      }),
    ),
  );

  const persist = (settings: DesktopOverlaySettings) =>
    Effect.gen(function* () {
      const encoded = yield* encodeOverlaySettings(settings);
      yield* fileSystem.makeDirectory(path.dirname(settingsPath), { recursive: true });
      const tempPath = `${settingsPath}.tmp`;
      yield* fileSystem.writeFileString(tempPath, `${encoded}\n`);
      yield* fileSystem.rename(tempPath, settingsPath);
    }).pipe(Effect.mapError((cause) => new DesktopOverlayWriteError({ path: settingsPath, cause })));

  return yield* makeOverlayService({
    platform: environment.platform,
    initialSettings: loaded.settings,
    initialError: loaded.error,
    shortcuts: electronShortcuts,
    persist,
  });
});

export const layer = Layer.effect(DesktopOverlay, make);

/** In-memory overlay for tests that only need the service to exist. It touches no window. */
export const layerTest = (platform: NodeJS.Platform = "linux") =>
  Layer.effect(
    DesktopOverlay,
    makeOverlayService({
      platform,
      initialSettings: { ...defaultStealthConfig(platform), enabled: false },
      initialError: null,
      shortcuts: {
        register: () => true,
        unregister: () => undefined,
        isRegistered: () => true,
      },
      persist: () => Effect.void,
    }),
  );
