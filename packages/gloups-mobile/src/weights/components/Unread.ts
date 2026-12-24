import { ActivityIndicator } from "@effect/ui-native/kit/ActivityIndicator";

import type { Trouble } from "#days/day";
import { t } from "#i18n/index";
import { Button } from "#kit/Button";
import { Text } from "#kit/Text";
import { type Look, theme } from "#kit/theme";

/** What stands in for the progress: a spinner, then that it cannot be read. */
export const Unread = <Msg>(
  h: Look<Msg>,
  {
    onRetry,
    retrying,
    trouble,
  }: {
    /** Why it cannot be read. Null while nobody knows yet. */
    readonly trouble: Trouble | null;
    readonly retrying: boolean;
    readonly onRetry: Msg;
  }
) => {
  const { language, scheme } = h.reads.app;
  const { color } = theme(scheme);

  return h.view
    .key("unread")
    .style({
      alignItems: "center",
      backgroundColor: color.background,
      flex: 1,
      gap: 14,
      justifyContent: "center",
      paddingHorizontal: 30,
    })
    .children(
      trouble === null
        ? ActivityIndicator(h, { props: { color: color.accent } })
        : [
            Text(h, "body", "inkSecondary")
              .style({ textAlign: "center" })
              .children(
                t(
                  language,
                  trouble === "network"
                    ? "home.progress.screen.offline"
                    : "home.progress.screen.error"
                )
              ),
            Button(h, {
              id: "retry",
              label: t(language, "common.retry"),
              loading: retrying,
              onPress: onRetry,
              variant: "secondary",
            }),
          ]
    );
};
