import { Button } from "#kit/Button";
import { Text } from "#kit/Text";
import { type Look, theme } from "#kit/theme";

/** Something the person has to know under the conversation, and what to do about it. */
export const Notice = <Msg>(
  h: Look<Msg>,
  {
    action,
    message,
    onPress,
    title,
  }: {
    readonly title: string;
    readonly message: string;
    readonly action: string;
    readonly onPress: Msg;
  }
) => {
  const { color, font, radius, space } = theme(h.reads.app.scheme);

  return h.view
    .style({
      backgroundColor: color.card,
      borderRadius: radius.card,
      gap: 6,
      padding: space.lg,
    })
    .children(
      Text(h, "bodyStrong").children(title),
      Text(h, "label", "inkSecondary").style(font.body).children(message),
      Button(h, {
        id: "notice",
        label: action,
        onPress,
        size: "compact",
        variant: "secondary",
      }).style({ alignSelf: "flex-start", marginTop: 6 })
    );
};
