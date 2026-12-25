import * as Atom from "effect/reactivity/Atom";
import * as Schema from "effect/Schema";
import * as UiAtom from "effect/ui/UiAtom";

/**
 * The barcode of the product last opened. The page of a nutrient explains it
 * over that product's page, and its address only names the nutrient.
 */
export const ShownProduct = UiAtom.share(
  Atom.make<string | null>(null).pipe(Atom.keepAlive),
  { name: "ShownProduct", schema: Schema.NullOr(Schema.String) }
);
