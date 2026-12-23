import { t } from "#i18n/index";

import { Button } from "./Button.ts";
import type { TapOptions } from "./Tap.ts";
import type { Look } from "./theme.ts";

/**
 * The way out of a screen or a sheet whose choices are saved as they are made:
 * without it, people look for a confirmation that already happened. Compact in
 * a sheet's top row, full to close a screen.
 */
export const OkButton = <Msg>(
  h: Look<Msg>,
  {
    compact = false,
    onPress,
  }: {
    readonly onPress: TapOptions<Msg>["onPress"];
    readonly compact?: boolean | undefined;
  }
) => {
  const label = t(h.reads.app.language, "common.ok");

  return compact
    ? Button(h, {
        id: "ok",
        label,
        onPress,
        size: "compact",
        variant: "secondary",
      }).style({ minWidth: 64 })
    : Button(h, { id: "ok", label, onPress });
};
