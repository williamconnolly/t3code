import { PROJECT_ICON_COLORS } from "../../projectIconColors";
import { AuthSettingsWriteScope } from "@t3tools/contracts/auth";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import {
  ENVIRONMENT_MACHINE_KINDS,
  isEnvironmentMachineKind,
} from "@t3tools/contracts/environment";
import { resolveEnvironmentMachineKind, type ServerConfig } from "@t3tools/contracts/server";
import { mSource, msg, T, useGT, useMessages } from "gt-react";

import type { MessageResolver } from "../../i18n/messages";
import { useUpdateEnvironmentSettings } from "../../hooks/useSettings";
import { useEnvironmentScope } from "../../state/session";
import { ENVIRONMENT_MACHINE_KIND_LABELS, EnvironmentMachineIcon } from "../EnvironmentMachineIcon";
import {
  MenuItem,
  MenuRadioGroup,
  MenuRadioItem,
  MenuSeparator,
  MenuSub,
  MenuSubPopup,
  MenuSubTrigger,
} from "../ui/menu";

function resolveEnvironmentIconPickerLock(
  input: {
    readonly serverConfig: Pick<ServerConfig, "environment"> | null;
    readonly operateAccess: "granted" | "denied" | "pending";
  },
  resolve: MessageResolver = mSource,
): string | null {
  if (input.serverConfig === null) {
    return resolve(msg("Connect to this environment to change its icon."));
  }
  if (input.operateAccess !== "granted") {
    return resolve(msg("Your session on this environment cannot change its settings."));
  }
  return null;
}

export function EnvironmentIconMenu({
  environmentId,
  serverConfig,
}: {
  readonly environmentId: EnvironmentId;
  readonly serverConfig: Pick<ServerConfig, "environment" | "settings"> | null;
}) {
  const gt = useGT();
  const resolve = useMessages();
  const updateSettings = useUpdateEnvironmentSettings(environmentId);
  const operateAccess = useEnvironmentScope(environmentId, AuthSettingsWriteScope)
    ? "granted"
    : "denied";
  const lock = resolveEnvironmentIconPickerLock({ serverConfig, operateAccess }, resolve);
  const detected = serverConfig?.environment.platform.machine ?? "server";
  const resolved = resolveEnvironmentMachineKind(serverConfig);
  const color = serverConfig?.settings?.environmentIconColor ?? null;
  const supportsColor = serverConfig?.environment.capabilities.environmentIconColor === true;

  return (
    <MenuSub>
      <MenuSubTrigger>
        <EnvironmentMachineIcon kind={resolved} iconColor={color} />
        <T>Icon</T>
      </MenuSubTrigger>
      <MenuSubPopup>
        {lock !== null ? (
          <>
            <MenuItem disabled className="whitespace-normal">
              {lock}
            </MenuItem>
            <MenuSeparator />
          </>
        ) : null}
        <MenuRadioGroup
          value={resolved}
          onValueChange={(next) => {
            if (lock !== null || !isEnvironmentMachineKind(next)) return;
            updateSettings({ environmentIcon: next === detected ? null : next });
          }}
        >
          {ENVIRONMENT_MACHINE_KINDS.map((kind) => (
            <MenuRadioItem key={kind} value={kind} disabled={lock !== null}>
              <span className="flex min-w-0 items-center gap-2">
                <EnvironmentMachineIcon
                  kind={kind}
                  iconColor={color}
                  className="size-3.5 shrink-0"
                />
                <span className="min-w-0 flex-1 truncate">
                  {resolve(ENVIRONMENT_MACHINE_KIND_LABELS[kind])}
                </span>
                {kind === detected ? (
                  <span className="shrink-0 text-xs text-muted-foreground">
                    {serverConfig?.environment.platform.machine
                      ? gt({ context: "machine kind detected automatically" })`detected`
                      : gt({ context: "machine kind used when none is detected" })`default`}
                  </span>
                ) : null}
              </span>
            </MenuRadioItem>
          ))}
        </MenuRadioGroup>
        {supportsColor ? (
          <>
            <MenuSeparator />
            <MenuSub>
              <MenuSubTrigger disabled={lock !== null}>
                <EnvironmentMachineIcon kind={resolved} iconColor={color} />
                <T>Color</T>
              </MenuSubTrigger>
              <MenuSubPopup>
                <MenuRadioGroup
                  value={color ?? "default"}
                  onValueChange={(value) => {
                    if (lock !== null) return;
                    const option = PROJECT_ICON_COLORS.find((entry) => entry.value === value);
                    if (value === "default" || option) {
                      updateSettings({ environmentIconColor: option?.value ?? null });
                    }
                  }}
                >
                  <MenuRadioItem value="default">
                    <EnvironmentMachineIcon kind={resolved} />
                    {gt`Use default`}
                  </MenuRadioItem>
                  {PROJECT_ICON_COLORS.map((option) => (
                    <MenuRadioItem key={option.value} value={option.value}>
                      <EnvironmentMachineIcon kind={resolved} iconColor={option.value} />
                      {resolve(option.label)}
                    </MenuRadioItem>
                  ))}
                </MenuRadioGroup>
              </MenuSubPopup>
            </MenuSub>
          </>
        ) : null}
      </MenuSubPopup>
    </MenuSub>
  );
}
