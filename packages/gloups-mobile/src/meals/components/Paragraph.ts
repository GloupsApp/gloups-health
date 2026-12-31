import { type Look, theme } from "#kit/theme";
import { LARGEST } from "#kit/typography";

/** The most the journal takes of one sentence. */
const LONGEST = 1000;

/** A field for a sentence, which opens with the keyboard. */
export const Paragraph = <Msg>(
  h: Look<Msg>,
  {
    label,
    placeholder,
    value,
  }: {
    readonly value: string;
    /** What a screen reader calls it. */
    readonly label: string;
    readonly placeholder: string;
  }
) => {
  const { color, text } = theme(h.reads.app.scheme);

  return h.input
    .value(value)
    .placeholder(placeholder)
    .props({
      accessibilityLabel: label,
      autoFocus: true,
      maxFontSizeMultiplier: LARGEST.body,
      maxLength: LONGEST,
      multiline: true,
      placeholderTextColor: color.inkSecondary,
    })
    .style({
      ...text.body,
      borderCurve: "continuous",
      color: color.ink,
      minHeight: 88,
      paddingBottom: 12,
      paddingHorizontal: 14,
      paddingTop: 12,
      textAlignVertical: "top",
    });
};
