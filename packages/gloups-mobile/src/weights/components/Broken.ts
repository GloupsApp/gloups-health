import { t } from "#i18n/index";
import { Text } from "#kit/Text";
import type { Look } from "#kit/theme";

/** What stands in for one block that failed, so the rest of its page goes on. */
export const Broken = <Msg>(h: Look<Msg>) =>
  Text(h, "caption", "inkSecondary")
    .style({ padding: 16, textAlign: "center" })
    .children(t(h.reads.app.language, "common.unavailable"));
