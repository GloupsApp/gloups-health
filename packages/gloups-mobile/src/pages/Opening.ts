import { ActivityIndicator } from "@effect/ui-native/kit/ActivityIndicator";

import { type Look, theme } from "#kit/theme";

/** What stands in while the app finds out which screens to show. */
export const Opening = <Msg>(h: Look<Msg>) => {
  const { color } = theme(h.reads.app.scheme);

  return h.view
    .style({
      alignItems: "center",
      backgroundColor: color.background,
      flex: 1,
      justifyContent: "center",
    })
    .children(ActivityIndicator(h, { props: { color: color.accent } }));
};
