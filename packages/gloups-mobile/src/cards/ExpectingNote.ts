import type { Profile } from "@gloups/domain/rules/profile";

import { t } from "#i18n/index";
import { Text } from "#kit/Text";
import { type Look, theme } from "#kit/theme";

/**
 * Beside the daily goal of someone pregnant or breastfeeding: what it leaves
 * out, and whom to follow.
 */
export const ExpectingNote = <Msg>(
  h: Look<Msg>,
  profile: Pick<Profile, "expecting"> | null
) =>
  profile?.expecting === true &&
  Text(h, "caption", "inkSecondary")
    .style({
      marginTop: theme(h.reads.app.scheme).space.sm,
      paddingHorizontal: theme(h.reads.app.scheme).space.lg,
    })
    .children(t(h.reads.app.language, "details.activity.expecting"));
