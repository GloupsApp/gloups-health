import { Late } from "#days/components/Late";
import type { Trouble } from "#days/day";
import { t } from "#i18n/index";
import { Text } from "#kit/Text";
import { type Look, theme } from "#kit/theme";

/**
 * Says that the figures are those of the last visit, and why. Draw it while
 * they are: it stays silent for a moment, since every start shows them before
 * the server has answered.
 */
export const StaleNote = <Msg>(h: Look<Msg>, trouble: Trouble) => {
  const { language, scheme } = h.reads.app;
  const { color, radius } = theme(scheme);

  return Late(h, {
    view: ({ late }) =>
      h.view.children(
        late &&
          h.view
            .style({
              backgroundColor: color.surface,
              borderRadius: radius.tile,
              marginTop: 12,
              paddingHorizontal: 16,
              paddingVertical: 12,
            })
            .children(
              Text(h, "caption", "inkOnSurface").children(
                t(
                  language,
                  trouble === "network"
                    ? "home.progress.screen.staleOffline"
                    : "home.progress.screen.staleServer"
                )
              )
            )
      ),
  });
};
