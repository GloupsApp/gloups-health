import { t } from "#i18n/index";
import { Button } from "#kit/Button";
import { Text } from "#kit/Text";
import { type Look, theme } from "#kit/theme";

/**
 * What stands in for a page that failed, so the rest of the app goes on. Every
 * page and every block that can fail alone is placed with a `fallback`: with
 * none, a component that fails leaves a blank. `onClose` is for a screen that
 * has one below to go back to, `onRetry` for what can be tried again.
 */
export const Unavailable = <Msg>(
  h: Look<Msg>,
  {
    onClose,
    onRetry,
  }: {
    readonly onClose?: Msg | undefined;
    readonly onRetry?: Msg | undefined;
  } = {}
) => {
  const { language, scheme } = h.reads.app;

  return h.view
    .style({
      alignItems: "center",
      backgroundColor: theme(scheme).color.background,
      flex: 1,
      gap: 16,
      justifyContent: "center",
      padding: 30,
    })
    .children(
      Text(h, "body", "inkSecondary")
        .style({ textAlign: "center" })
        .children(t(language, "common.unavailable")),
      onClose !== undefined &&
        Button(h, {
          id: "unavailable",
          label: t(language, "common.close"),
          onPress: onClose,
          size: "compact",
          variant: "secondary",
        }),
      onRetry !== undefined &&
        Button(h, {
          id: "retry",
          label: t(language, "common.retry"),
          onPress: onRetry,
          size: "compact",
          variant: "secondary",
        })
    );
};
