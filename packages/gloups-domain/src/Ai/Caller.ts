import type { PersonId } from '../Person.id.ts';
import type { Language } from '../rules/language.ts';

/** Who a call is for. */
export interface Caller {
  /** Who pays for it in the ledger: null when it is nobody's, like the macros of a shared product. */
  readonly person: PersonId | null;
  /** What they read, so the answer names foods in it. */
  readonly language: Language;
}
