import { ENVIRONMENT_MACHINE_KIND_LABELS } from "@t3tools/client-runtime/environment-identity";
import { MACHINE_SYMBOLS } from "@t3tools/client-runtime/machine-symbols";
import { useAtomValue } from "@effect/atom-react";
import * as Atom from "effect/reactivity/Atom";
import { projectIconColorClassNames } from "../lib/projectIcon";
import { serverEnvironment } from "../state/server";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { EnvironmentMachineKind } from "@t3tools/contracts/environment";
import { useMessages } from "gt-react-native";

import { SymbolView, type AppSymbolName } from "./ui/AppSymbol";

export const ENVIRONMENT_MACHINE_SYMBOLS: typeof MACHINE_SYMBOLS &
  Record<EnvironmentMachineKind, AppSymbolName> = MACHINE_SYMBOLS;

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
