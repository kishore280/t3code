import { createFileRoute } from "@tanstack/react-router";

import { OverlaySettings } from "../components/settings/OverlaySettings";

export const Route = createFileRoute("/_chat/settings/overlay")({
  component: OverlaySettings,
});
