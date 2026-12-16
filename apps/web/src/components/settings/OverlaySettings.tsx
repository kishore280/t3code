import type {
  DesktopOverlaySettings,
  DesktopOverlayShortcutAction,
  DesktopOverlayState,
} from "@t3tools/contracts";
import { useGT } from "gt-react";
import { useCallback, useEffect, useRef, useState } from "react";

import { Alert, AlertDescription, AlertTitle } from "../ui/alert";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { Switch } from "../ui/switch";
import { SettingsPageContainer, SettingsRow, SettingsSection } from "./settingsLayout";

const SHORTCUT_ORDER: ReadonlyArray<DesktopOverlayShortcutAction> = [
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

/** Actions that hide or lock the window, so the Test button undoes them after two seconds. */
const SELF_REVERTING: ReadonlySet<DesktopOverlayShortcutAction> = new Set([
  "toggleVisibility",
  "toggleClickThrough",
  "toggleProtection",
]);

function overlayBridge() {
  return typeof window === "undefined" ? undefined : window.desktopBridge;
}

function errorMessage(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause);
}

export function OverlaySettings() {
  const gt = useGT();
  const bridge = overlayBridge();
  const [state, setState] = useState<DesktopOverlayState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [opacityText, setOpacityText] = useState("");
  const [stepText, setStepText] = useState("");
  const [shortcutText, setShortcutText] = useState<Partial<Record<DesktopOverlayShortcutAction, string>>>({});
  const mounted = useRef(true);

  const adopt = useCallback((next: DesktopOverlayState) => {
    if (!mounted.current) return;
    setState(next);
    setOpacityText(String(Math.round(next.settings.opacity * 100)));
    setStepText(String(next.settings.moveStepPx));
    setShortcutText({ ...next.settings.shortcuts });
  }, []);

  const refresh = useCallback(async () => {
    if (!bridge?.getOverlayState) return;
    try {
      adopt(await bridge.getOverlayState());
      setError(null);
    } catch (cause) {
      setError(errorMessage(cause));
    }
  }, [adopt, bridge]);

  useEffect(() => {
    mounted.current = true;
    void refresh();
    return () => {
      mounted.current = false;
    };
  }, [refresh]);

  const save = useCallback(
    async (settings: DesktopOverlaySettings) => {
      if (!bridge?.setOverlaySettings) return;
      setBusy(true);
      try {
        adopt(await bridge.setOverlaySettings(settings));
        setError(null);
      } catch (cause) {
        setError(errorMessage(cause));
      } finally {
        if (mounted.current) setBusy(false);
      }
    },
    [adopt, bridge],
  );

  const run = useCallback(
    async (action: DesktopOverlayShortcutAction) => {
      if (!bridge?.runOverlayAction) return;
      try {
        adopt(await bridge.runOverlayAction(action));
        if (SELF_REVERTING.has(action)) {
          window.setTimeout(() => {
            void bridge.runOverlayAction(action).then(adopt, (cause) => setError(errorMessage(cause)));
          }, 2000);
        }
      } catch (cause) {
        setError(errorMessage(cause));
      }
    },
    [adopt, bridge],
  );

  if (!bridge?.getOverlayState) {
    return (
      <SettingsPageContainer>
        <SettingsSection title={gt`Overlay`}>
          <SettingsRow
            title={gt`Desktop app only`}
            description={gt`The overlay changes the desktop window. Open this page in the desktop app.`}
          />
        </SettingsSection>
      </SettingsPageContainer>
    );
  }

  if (!state) {
    return (
      <SettingsPageContainer>
        <SettingsSection title={gt`Overlay`}>
          <SettingsRow
            title={error ? gt`The overlay state could not be loaded` : gt`Loading…`}
            description={error ?? undefined}
            control={
              <Button size="xs" variant="outline" onClick={() => void refresh()}>
                {gt`Retry`}
              </Button>
            }
          />
        </SettingsSection>
      </SettingsPageContainer>
    );
  }

  const { settings, support, defaults } = state;
  const patch = (changes: Partial<DesktopOverlaySettings>) => void save({ ...settings, ...changes });
  const statusVariant = { active: "success", disabled: "secondary", failed: "error", waiting: "warning" } as const;
  const statusLabel = {
    active: gt`Active`,
    disabled: gt`Off`,
    failed: gt`Not working`,
    waiting: gt`Waiting for window`,
  } as const;

  const commitOpacity = () => {
    const percent = Number(opacityText);
    if (!Number.isFinite(percent)) return setOpacityText(String(Math.round(settings.opacity * 100)));
    patch({ opacity: percent / 100 });
  };
  const commitStep = () => {
    const value = Number(stepText);
    if (!Number.isFinite(value)) return setStepText(String(settings.moveStepPx));
    patch({ moveStepPx: value });
  };
  const commitShortcut = (action: DesktopOverlayShortcutAction) => {
    const next = (shortcutText[action] ?? "").trim();
    if (next === settings.shortcuts[action]) return;
    patch({ shortcuts: { ...settings.shortcuts, [action]: next } });
  };

  const shortcutLabels: Record<DesktopOverlayShortcutAction, string> = {
    toggleVisibility: gt`Hide or show the window`,
    toggleClickThrough: gt`Click-through on or off`,
    toggleProtection: gt`Capture protection on or off`,
    opacityUp: gt`More opaque`,
    opacityDown: gt`More transparent`,
    moveUp: gt`Move up`,
    moveDown: gt`Move down`,
    moveLeft: gt`Move left`,
    moveRight: gt`Move right`,
  };

  const unsupportedNote = (supported: boolean, note: string) => (supported ? undefined : note);
  const shortcutState = new Map(state.shortcuts.map((entry) => [entry.action, entry]));

  return (
    <SettingsPageContainer>
      <SettingsSection
        title={gt`Overlay status`}
        description={gt`Shows what is really happening on this computer. Nothing here is hidden if it fails.`}
        headerAction={
          <Button size="xs" variant="outline" onClick={() => void refresh()}>
            {gt`Refresh`}
          </Button>
        }
      >
        <SettingsRow
          title={gt`State`}
          description={gt`Platform: ${state.platform}`}
          control={<Badge variant={statusVariant[state.status]}>{statusLabel[state.status]}</Badge>}
        />
        {state.live ? (
          <SettingsRow
            title={gt`Right now`}
            description={gt`Visible: ${state.live.visible ? gt`yes` : gt`no`} · Click-through: ${state.live.clickThrough ? gt`on` : gt`off`} · Capture protection: ${state.live.protectedFromCapture ? gt`on` : gt`off`} · Opacity: ${Math.round(state.live.opacity * 100)}%`}
          />
        ) : null}
        {state.error ? (
          <div className="px-3 py-2 sm:px-4">
            <Alert variant="error">
              <AlertTitle>{gt`Problem`}</AlertTitle>
              <AlertDescription>{state.error}</AlertDescription>
            </Alert>
          </div>
        ) : null}
        {support.notes.map((note) => (
          <div key={note} className="px-3 py-2 sm:px-4">
            <Alert variant="warning">
              <AlertDescription>{note}</AlertDescription>
            </Alert>
          </div>
        ))}
        {error ? (
          <div className="px-3 py-2 sm:px-4">
            <Alert variant="error">
              <AlertTitle>{gt`Last action failed`}</AlertTitle>
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          </div>
        ) : null}
      </SettingsSection>

      <SettingsSection title={gt`Window`}>
        <SettingsRow
          title={gt`Enable overlay`}
          description={gt`Turns every setting below on or off. Saved, and applied at once.`}
          control={
            <Switch
              checked={settings.enabled}
              disabled={busy}
              aria-label={gt`Enable overlay`}
              onCheckedChange={(checked) => patch({ enabled: checked })}
            />
          }
        />
        <SettingsRow
          title={gt`Hide from screen capture`}
          description={
            unsupportedNote(support.contentProtection, gt`Not supported on this system.`) ??
            gt`Asks Windows or macOS to leave this window out of screenshots, screen sharing and recordings.`
          }
          control={
            <Switch
              checked={settings.contentProtection}
              disabled={busy || !settings.enabled}
              aria-label={gt`Hide from screen capture`}
              onCheckedChange={(checked) => patch({ contentProtection: checked })}
            />
          }
        />
        <SettingsRow
          title={gt`Always on top`}
          description={gt`Keeps the window above other windows, also above full-screen apps.`}
          control={
            <Switch
              checked={settings.alwaysOnTop}
              disabled={busy || !settings.enabled}
              aria-label={gt`Always on top`}
              onCheckedChange={(checked) => patch({ alwaysOnTop: checked })}
            />
          }
        />
        <SettingsRow
          title={gt`Show on every desktop`}
          description={gt`Keeps the window with you when you switch virtual desktops or Spaces.`}
          control={
            <Switch
              checked={settings.visibleOnAllWorkspaces}
              disabled={busy || !settings.enabled}
              aria-label={gt`Show on every desktop`}
              onCheckedChange={(checked) => patch({ visibleOnAllWorkspaces: checked })}
            />
          }
        />
        <SettingsRow
          title={gt`Hide from taskbar`}
          description={
            unsupportedNote(support.hideFromTaskbar, gt`Not supported on macOS. The Dock icon stays.`) ??
            gt`Removes the taskbar button.`
          }
          control={
            <Switch
              checked={settings.hideFromTaskbar}
              disabled={busy || !settings.enabled || !support.hideFromTaskbar}
              aria-label={gt`Hide from taskbar`}
              onCheckedChange={(checked) => patch({ hideFromTaskbar: checked })}
            />
          }
        />
        <SettingsRow
          title={gt`Start click-through`}
          description={gt`Mouse clicks go to the window behind this one. Use the hotkey to switch it back.`}
          control={
            <Switch
              checked={settings.startClickThrough}
              disabled={busy || !settings.enabled}
              aria-label={gt`Start click-through`}
              onCheckedChange={(checked) => patch({ startClickThrough: checked })}
            />
          }
        />
      </SettingsSection>

      <SettingsSection title={gt`Look and movement`}>
        <SettingsRow
          title={gt`Opacity (%)`}
          description={gt`20 to 100. Lower values let you see through the window.`}
          control={
            <Input
              className="w-24"
              size="sm"
              type="number"
              min={20}
              max={100}
              value={opacityText}
              disabled={busy || !settings.enabled}
              aria-label={gt`Opacity percent`}
              onChange={(event) => setOpacityText(event.target.value)}
              onBlur={commitOpacity}
              onKeyDown={(event) => event.key === "Enter" && commitOpacity()}
            />
          }
        />
        <SettingsRow
          title={gt`Move step (px)`}
          description={gt`How far the move hotkeys shift the window. 5 to 400.`}
          control={
            <Input
              className="w-24"
              size="sm"
              type="number"
              min={5}
              max={400}
              value={stepText}
              disabled={busy || !settings.enabled}
              aria-label={gt`Move step in pixels`}
              onChange={(event) => setStepText(event.target.value)}
              onBlur={commitStep}
              onKeyDown={(event) => event.key === "Enter" && commitStep()}
            />
          }
        />
      </SettingsSection>

      <SettingsSection
        title={gt`Hotkeys`}
        description={gt`Global keys, so they work when another app has focus. Use Electron key names, for example Control+Alt+H. A red mark means another app owns that key.`}
      >
        {SHORTCUT_ORDER.map((action) => {
          const entry = shortcutState.get(action);
          return (
            <SettingsRow
              key={action}
              title={shortcutLabels[action]}
              description={
                settings.enabled && entry
                  ? entry.registered
                    ? gt`Working`
                    : gt`Not registered: another app uses this key, or the key name is not valid.`
                  : undefined
              }
              control={
                <div className="flex items-center gap-2">
                  <Input
                    className="w-44"
                    size="sm"
                    font="mono"
                    value={shortcutText[action] ?? ""}
                    disabled={busy || !settings.enabled}
                    aria-label={shortcutLabels[action]}
                    onChange={(event) => setShortcutText((current) => ({ ...current, [action]: event.target.value }))}
                    onBlur={() => commitShortcut(action)}
                    onKeyDown={(event) => event.key === "Enter" && commitShortcut(action)}
                  />
                  <Button
                    size="xs"
                    variant="outline"
                    disabled={busy || state.status !== "active"}
                    onClick={() => void run(action)}
                  >
                    {SELF_REVERTING.has(action) ? gt`Test (2 s)` : gt`Test`}
                  </Button>
                </div>
              }
            />
          );
        })}
      </SettingsSection>

      <SettingsSection title={gt`Reset`}>
        <SettingsRow
          title={gt`Restore defaults`}
          description={gt`Puts every setting and hotkey above back to its starting value.`}
          control={
            <Button size="xs" variant="outline" disabled={busy} onClick={() => void save(defaults)}>
              {gt`Reset`}
            </Button>
          }
        />
      </SettingsSection>
    </SettingsPageContainer>
  );
}
