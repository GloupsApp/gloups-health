import { Runtime, Schema } from 'effect';

/** Why the import goes no further, in words for whoever runs it. It names tables and ids, never what a row holds. */
export class ImportStopped extends Schema.TaggedError<ImportStopped, { readonly brand: unique symbol }>()(
  'ImportStopped',
  { message: Schema.String },
) {
  /** `main.ts` says it, in fewer words than the runtime would. */
  override readonly [Runtime.errorReported] = false;
}
