import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";

import { expo } from "./Module.ts";

/** One of the phone's languages. */
export interface Locale {
  /** A language of its own, such as `fr`. */
  readonly languageCode: string | null;
  /** The language and its region, such as `fr-CA`. */
  readonly languageTag: string;
  /** The phone's region, such as `CA`. */
  readonly regionCode: string | null;
}

export class Locales extends Context.Service<
  Locales,
  {
    /** The phone's languages, first choice first. None if it cannot say. */
    readonly current: Effect.Effect<readonly Locale[]>;
  }
>()("@gloups/mobile/native/services/Locales") {}

interface ExpoLocalization {
  readonly getLocales: () => readonly Locale[];
}

const localization = expo<ExpoLocalization>("ExpoLocalization");

export const layer = Layer.succeed(
  Locales,
  Locales.of({
    current: localization("getLocales", (native) => native.getLocales()).pipe(
      Effect.orElseSucceed((): readonly Locale[] => [])
    ),
  })
);

export const layerTest = (locales: readonly Locale[]): Layer.Layer<Locales> =>
  Layer.succeed(Locales, Locales.of({ current: Effect.succeed(locales) }));
