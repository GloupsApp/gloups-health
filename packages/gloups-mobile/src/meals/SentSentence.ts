import * as Atom from "effect/reactivity/Atom";
import * as Schema from "effect/Schema";
import * as UiAtom from "effect/ui/UiAtom";

/**
 * The sentence the person sent from the camera, for the sheet that opens in its
 * place to ask about. It stays out of the address, which anyone can write: a
 * link would send words to the model, and spend an analysis, unasked.
 */
export const SentSentence = UiAtom.share(
  Atom.make<string | null>(null).pipe(Atom.keepAlive),
  { name: "SentSentence", schema: Schema.NullOr(Schema.String) }
);
