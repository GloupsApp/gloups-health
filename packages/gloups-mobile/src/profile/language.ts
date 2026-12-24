import { Language } from "@gloups/domain/rules/language";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Schema from "effect/Schema";
import * as Command from "effect/ui/Command";

import { keepLanguageChoice, languageChoice } from "#i18n/choice";
import { LanguageChoice, speechOf } from "#i18n/language";
import { Locales } from "#native/services/Locales";
import { Reminders } from "#reminders/Reminders";
import { overServices } from "#session/services/over-services";
import { tellWidget } from "#sync/language";

const Languages = Schema.Struct({
  choice: LanguageChoice,
  /** What the phone's own languages come to. */
  system: Language,
});

/** The language they chose, and the one their phone would. */
export class ReadLanguages extends Command.Service<ReadLanguages>()(
  "profile/ReadLanguages",
  { success: Languages }
) {
  static readonly layer = this.toLayer(
    overServices(() =>
      Effect.gen(function* () {
        const locales = yield* Locales;
        const choice = yield* languageChoice;
        const phone = yield* locales.current;

        return {
          choice,
          system: speechOf({ choice: "system", phone }).language,
        };
      })
    )
  );
}

/**
 * Has the app speak another language: its screens by what this answers, the
 * widget and the reminders by itself.
 */
export class ChooseLanguage extends Command.Service<ChooseLanguage>()(
  "profile/ChooseLanguage",
  {
    args: { choice: LanguageChoice },
    success: Schema.Struct({ language: Language, locale: Schema.String }),
  }
) {
  static readonly layer = this.toLayer(
    overServices(({ choice }: { readonly choice: LanguageChoice }) =>
      Effect.gen(function* () {
        const locales = yield* Locales;
        const { speakAgain } = yield* Reminders;
        yield* keepLanguageChoice(choice);
        yield* tellWidget;
        yield* speakAgain;

        return speechOf({ choice, phone: yield* locales.current });
      })
    )
  );
}

export const layer = Layer.merge(ReadLanguages.layer, ChooseLanguage.layer);
