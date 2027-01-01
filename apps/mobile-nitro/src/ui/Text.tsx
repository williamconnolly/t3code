import { createContext, useContext, useMemo, type ComponentProps, type ReactNode } from "react";
import { Text as NativeText, TextInput as NativeTextInput } from "nitro-ui-renderer";

import { DEFAULT_BASE_FONT_SIZE } from "../state/preferences.logic.ts";
import { useAppearanceTypography } from "./fonts.ts";

const TextScale = createContext((points: number) => points);

// One subscription for the tree, including list portals. Native previews already use resolved sizes.
export function TextSizeProvider({ children }: { readonly children: ReactNode }) {
  const {
    appearance: { baseFontSize },
  } = useAppearanceTypography();
  const scale = useMemo(
    () => (points: number) =>
      Math.max(8, Math.round((points * baseFontSize) / DEFAULT_BASE_FONT_SIZE)),
    [baseFontSize],
  );
  return <TextScale.Provider value={scale}>{children}</TextScale.Provider>;
}

export function useTextScale() {
  return useContext(TextScale);
}

export function Text({ fontSize = 17, lineHeight, ...props }: ComponentProps<typeof NativeText>) {
  const scale = useTextScale();
  return (
    <NativeText
      {...props}
      fontSize={scale(fontSize)}
      {...(lineHeight === undefined ? {} : { lineHeight: scale(lineHeight) })}
    />
  );
}

export function TextInput(props: ComponentProps<typeof NativeTextInput>) {
  const scale = useTextScale();
  return <NativeTextInput {...props} fontSize={scale(props.fontSize ?? 17)} />;
}
