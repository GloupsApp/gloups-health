import { Glass } from "#kit/Glass";
import { Icon, type IconName } from "#kit/Icon";
import { Tap } from "#kit/Tap";
import { type Look, theme } from "#kit/theme";

const TARGET = 44;

/** A sign on a round piece of glass, to leave or go back. */
export const RoundButton = <Msg>(
  h: Look<Msg>,
  {
    dark = false,
    icon,
    id,
    label,
    onPress,
  }: {
    readonly id: string;
    readonly icon: IconName;
    readonly label: string;
    readonly onPress: Msg;
    /** Over the camera. */
    readonly dark?: boolean | undefined;
  }
) => {
  const { color, overlay } = theme(h.reads.app.scheme);

  return Tap(h, { id, onPress: () => onPress })
    .prop("accessibilityLabel", label)
    .children(
      Glass(h, {
        dark,
        fallback: dark ? undefined : color.surface,
        interactive: true,
      })
        .style({
          alignItems: "center",
          borderRadius: TARGET / 2,
          height: TARGET,
          justifyContent: "center",
          width: TARGET,
        })
        .children(
          Icon({
            color: dark ? overlay.onGlass : color.ink,
            name: icon,
            size: 17,
            weight: "bold",
          })
        )
    );
};
