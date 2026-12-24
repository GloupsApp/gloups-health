import { ActivityIndicator } from "@effect/ui-native/kit/ActivityIndicator";

import { t } from "#i18n/index";
import { Button } from "#kit/Button";
import { Text } from "#kit/Text";
import { type Look, theme } from "#kit/theme";

/** What stands in for the progress: a spinner, then that it cannot be read. */
export const Unread = <Msg>(
  h: Look<Msg>,
  {
    failed,
    onRetry,
    retrying,
  }: {
    readonly failed: boolean;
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
      failed
        ? [
            Text(h, "body", "inkSecondary")
              .style({ textAlign: "center" })
              .children(t(language, "home.progress.screen.error")),
            Button(h, {
              id: "retry",
              label: t(language, "common.retry"),
              loading: retrying,
              onPress: onRetry,
              variant: "secondary",
            }),
          ]
        : ActivityIndicator(h, { props: { color: color.accent } })
    );
};
