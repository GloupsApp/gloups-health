import { type Look, theme, type Tone } from "./theme.ts";
import { LARGEST, type TextStyle } from "./typography.ts";

/** A line or a paragraph in one of the app's text styles. */
export const Text = <Msg>(
  h: Look<Msg>,
  style: TextStyle,
  tone: Tone = "ink"
) => {
  const { color, text } = theme(h.reads.app.scheme);

  return h.text
    .prop("maxFontSizeMultiplier", LARGEST[style])
    .style({ ...text[style], color: color[tone] });
};

/** A screen's or a group's title, which a screen reader can jump to. */
export const Heading = <Msg>(h: Look<Msg>, style: TextStyle, tone?: Tone) =>
  Text(h, style, tone).prop("role", "heading");

/** Small grey capitals above a group. */
export const Eyebrow = <Msg>(h: Look<Msg>) =>
  Heading(h, "eyebrow", "inkSecondary");
