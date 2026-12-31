import { type Look, theme } from "./theme.ts";

/** A white group with round corners, as the system lists settings. */
export const Group = <Msg>(h: Look<Msg>) => {
  const { color, radius } = theme(h.reads.app.scheme);

  return h.view.style({
    backgroundColor: color.card,
    borderCurve: "continuous",
    borderRadius: radius.card,
    overflow: "hidden",
  });
};
