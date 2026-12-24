import { type Look, theme } from "./theme.ts";

/**
 * Behind the clock, over a page with no title bar: without it, what scrolls
 * shows through the time and the battery.
 */
export const UnderClock = <Msg>(h: Look<Msg>) => {
  const { insets, scheme } = h.reads.app;

  return h.view.key("clock").style({
    backgroundColor: theme(scheme).color.background,
    height: insets.top,
    left: 0,
    pointerEvents: "none",
    position: "absolute",
    right: 0,
    top: 0,
  });
};
