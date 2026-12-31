import { Heading, Text } from "./Text.ts";
import { type Look, theme } from "./theme.ts";

/** What a sheet is about: its title, and a sentence under it. */
export const Intro = <Msg>(
  h: Look<Msg>,
  { title, words }: { readonly title: string; readonly words: string }
) => {
  const { space } = theme(h.reads.app.scheme);

  return h.view
    .style({ gap: space.xs, paddingHorizontal: space.xs })
    .children(
      Heading(h, "title").children(title),
      Text(h, "body", "inkSecondary").children(words)
    );
};
