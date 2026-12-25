/**
 * An answer as it is written. A stream of these ends with `Done` or fails with
 * `AiFailure`; interrupting it closes the provider's connection, which is how a
 * run is cancelled.
 */
export type Written<Part, Whole> =
  /** For display only: what counts is the whole. */
  | { readonly _tag: 'Part'; readonly part: Part }
  /** The model is asked again: the parts so far no longer stand. */
  | { readonly _tag: 'Restarted' }
  | {
      readonly _tag: 'Done';
      readonly value: Whole;
      /** The one that answered. */
      readonly model: string;
    };
