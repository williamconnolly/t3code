import { Platform } from "nitro-ui-core";

/** apps/mobile's MOBILE_TYPOGRAPHY: the text roles at the default 16 pt base size. */
export const TEXT_ROLES = {
  micro: 11,
  caption: 12,
  label: 13,
  footnote: 14,
  body: 16,
  headline: 18,
  title: 21,
} as const;

/**
 * apps/mobile's Tailwind spacing on iOS, where its rem is 14 pt (metro.config.js), so `px-4` is
 * 14 and `min-h-14` 49. Android keeps the 16 pt scale its screens were tuned to.
 */
export function rem(units: number): number {
  return Platform.OS === "ios" ? units * 14 : units * 16;
}
