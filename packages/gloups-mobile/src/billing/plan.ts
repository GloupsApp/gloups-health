import type { SavedMe } from "@gloups/client/saved";
import { isPaid } from "@gloups/domain/rules/billing";
import type { Language } from "@gloups/domain/rules/language";
import { analysesState } from "@gloups/domain/rules/quota";
import * as Option from "effect/Option";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import type * as Query from "effect/ui/Query";

import { t } from "#i18n/index";

export interface Reader {
  readonly me: Query.Result<typeof SavedMe>;
  /** In milliseconds: a plan the store gave an end to stops by itself. */
  readonly now: number;
}

const accountOf = ({ me }: Reader) =>
  me.pipe(
    AsyncResult.value,
    Option.flatMap(({ state }) => state)
  );

export const paysNow = (reader: Reader): boolean =>
  Option.exists(accountOf(reader), ({ plan }) => isPaid(plan, reader.now));

/** What is left of the day's analyses, in words. Null while unknown or endless. */
export const analysesLeft = ({
  language,
  ...reader
}: Reader & { readonly language: Language }): string | null =>
  accountOf(reader).pipe(
    Option.map((account) => {
      const { remaining } = analysesState(account, reader.now);

      if (remaining === null) {
        return null;
      }

      if (remaining === 0) {
        return t(language, "home.quota.noneLeft");
      }

      return remaining === 1
        ? t(language, "home.quota.leftOne", { n: remaining })
        : t(language, "home.quota.leftMany", { n: remaining });
    }),
    Option.getOrNull
  );

/** The store the phone buys from, by its name. */
export const storeOf = (os: string): string =>
  os === "android" ? "Google Play" : "App Store";
