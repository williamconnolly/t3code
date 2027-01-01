import { RegistryContext } from "@effect/atom-react";
import type { ReactNode } from "react";

import { appAtomRegistry } from "./state/registry.ts";
import { TextSizeProvider } from "./ui/Text.tsx";

// Native sheets rendered with renderRoot have their own React tree.
export function AppProviders({ children }: { readonly children: ReactNode }) {
  return (
    <RegistryContext.Provider value={appAtomRegistry}>
      <TextSizeProvider>{children}</TextSizeProvider>
    </RegistryContext.Provider>
  );
}
