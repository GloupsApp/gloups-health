import { t } from "#i18n/index";
import { Button } from "#kit/Button";
import { Text } from "#kit/Text";
import type { Look } from "#kit/theme";

import type { Trouble } from "../day.ts";
import { Banner } from "./Banner.ts";

/** Nothing of the day was ever read here: why, and a way to try again. */
export const TodayTrouble = <Msg>(
  h: Look<Msg>,
  { onRetry, trouble }: { readonly trouble: Trouble; readonly onRetry: Msg }
) => {
  const { language } = h.reads.app;

  return h.view
    .style({
      alignItems: "center",
      gap: 16,
      paddingHorizontal: 30,
      paddingTop: 120,
    })
    .children(
      Text(h, "heading")
        .style({ textAlign: "center" })
        .children(t(language, "home.today.trouble.title")),
      // Which of them it is decides what the person can do about it.
      Text(h, "bodyStrong", "inkSecondary")
        .style({ textAlign: "center" })
        .children(t(language, `home.today.trouble.${trouble}`)),
      Button(h, {
        id: "retry",
        label: t(language, "common.retry"),
        onPress: onRetry,
        variant: "secondary",
      })
    );
};

/** The day on screen was saved earlier: why it may be out of date. */
export const StaleBanner = <Msg>(h: Look<Msg>, trouble: Trouble) => {
  const { language } = h.reads.app;
  const isOffline = trouble === "network";

  return Banner(h, {
    body: t(
      language,
      isOffline ? "home.today.stale.offlineBody" : "home.today.stale.serverBody"
    ),
    icon: "offline",
    title: t(
      language,
      isOffline
        ? "home.today.stale.offlineTitle"
        : "home.today.stale.serverTitle"
    ),
  });
};
