import { useAtomValue } from "@effect/atom-react";
import type { EnvironmentId, EnvironmentMachineKind } from "@t3tools/contracts";
import { Atom } from "effect/reactivity";
import { projectIconColorClassNames } from "../lib/projectIcon";
import { serverEnvironment } from "../state/server";
import { msg, useMessages } from "gt-react-native";

import { SymbolView, type AppSymbolName } from "./ui/AppSymbol";

export const ENVIRONMENT_MACHINE_SYMBOLS = {
  server: "server.rack",
  cloud: "cloud",
  linux: "terminal",
  desktop: "desktopcomputer",
  laptop: "laptopcomputer",
  "mac-mini": "macmini",
  "mac-studio": "macstudio",
} as const satisfies Record<EnvironmentMachineKind, AppSymbolName>;

const ENVIRONMENT_MACHINE_KIND_LABELS: Record<EnvironmentMachineKind, string> = {
  server: msg("Server", { $context: "machine type" }),
  cloud: msg("Cloud VM"),
  linux: msg("Linux/WSL"),
  desktop: msg("Desktop", { $context: "machine type" }),
  laptop: msg("Laptop"),
  "mac-mini": msg("Mini PC"),
  "mac-studio": msg("Workstation"),
};

const environmentIconColorAtom = Atom.family((environmentId: EnvironmentId | null) =>
  Atom.make((get) =>
    environmentId === null
      ? null
      : (get(serverEnvironment.configValueAtom(environmentId))?.settings.environmentIconColor ??
        null),
  ),
);

export function EnvironmentMachineSymbol(props: {
  readonly environmentId?: EnvironmentId | null | undefined;
  readonly kind: EnvironmentMachineKind;
  readonly size: number;
  readonly tintColorClassName: string;
}) {
  const m = useMessages();
  const color = useAtomValue(environmentIconColorAtom(props.environmentId ?? null));
  return (
    <SymbolView
      accessibilityLabel={m(ENVIRONMENT_MACHINE_KIND_LABELS[props.kind])}
      name={ENVIRONMENT_MACHINE_SYMBOLS[props.kind]}
      size={props.size}
      tintColorClassName={color ? projectIconColorClassNames(color).tint : props.tintColorClassName}
      type="monochrome"
    />
  );
}
