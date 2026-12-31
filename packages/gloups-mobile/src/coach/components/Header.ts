import { GloupMark } from "#drawings/GloupMark";
import { t } from "#i18n/index";
import { Glass } from "#kit/Glass";
import { Icon, type IconName } from "#kit/Icon";
import { sheetTop } from "#kit/Sheet";
import { Tap } from "#kit/Tap";
import { Heading } from "#kit/Text";
import { type Look, theme } from "#kit/theme";

const TARGET = 44;

const Round = <Msg>(
  h: Look<Msg>,
  {
    icon,
    label,
    onPress,
  }: {
    readonly icon: { readonly name: IconName; readonly size: number };
    readonly label: string;
    readonly onPress: Msg;
  }
) => {
  const { color } = theme(h.reads.app.scheme);

  return Tap(h, { id: icon.name, onPress })
    .prop("accessibilityLabel", label)
    .children(
      Glass(h, { interactive: true })
        .style({
          alignItems: "center",
          borderRadius: TARGET / 2,
          height: TARGET,
          justifyContent: "center",
          width: TARGET,
        })
        .children(Icon({ ...icon, color: color.ink, weight: "bold" }))
    );
};

/** The top of the sheet: the way out, the coach's face, and what is rarely asked for. */
export const Header = <Msg>(
  h: Look<Msg>,
  { onClose, onMore }: { readonly onClose: Msg; readonly onMore: Msg }
) => {
  const { app } = h.reads;
  const { language, scheme } = app;
  const { space } = theme(scheme);

  return h.view
    .style({
      alignItems: "center",
      flexDirection: "row",
      paddingBottom: space.sm,
      paddingHorizontal: space.screen,
      paddingTop: sheetTop(app),
    })
    .children(
      Round(h, {
        icon: { name: "close", size: 17 },
        label: t(language, "planning.coach.closeA11y"),
        onPress: onClose,
      }),
      h.view
        .style({
          alignItems: "center",
          flex: 1,
          flexDirection: "row",
          gap: 8,
          justifyContent: "center",
        })
        .children(
          GloupMark(h, { props: { enter: true, size: 30 } }),
          Heading(h, "heading")
            .props({
              adjustsFontSizeToFit: true,
              minimumFontScale: 0.6,
              numberOfLines: 1,
            })
            .style({ flexShrink: 1 })
            .children(t(language, "planning.coach.title"))
        ),
      Round(h, {
        icon: { name: "more", size: 19 },
        label: t(language, "planning.coach.moreA11y"),
        onPress: onMore,
      })
    );
};
