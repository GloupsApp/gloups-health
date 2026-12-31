import type { Language } from "@gloups/domain/rules/language";
import type { QuotaState } from "@gloups/domain/rules/quota";
import { dual } from "effect/Function";

import type { Written } from "#i18n/format";
import { t } from "#i18n/index";

/** How many analyses are left today. Null when nothing counts them. */
export const quotaLabel: Written<
  Pick<QuotaState, "remaining">,
  Language,
  string | null
> = dual(2, ({ remaining }: QuotaState, language: Language) => {
  if (remaining === null) {
    return null;
  }

  if (remaining === 0) {
    return t(language, "home.quota.noneLeft");
  }

  return t(
    language,
    remaining === 1 ? "home.quota.leftOne" : "home.quota.leftMany",
    { n: remaining }
  );
});
