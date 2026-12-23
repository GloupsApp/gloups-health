import * as Schema from 'effect/Schema';
import * as Str from 'effect/String';

import { isPersonId, personOf } from '../owned.ts';

/** One request to the model for meals to come: `<person>.<name>`, the name made by the phone. */
export const KitchenRunId = Schema.String.pipe(Schema.brand('KitchenRunId'));
export type KitchenRunId = typeof KitchenRunId.Type;

/** What the phone called it. The cooking session it writes takes the same name. */
export function runName(run: string): string {
  return Str.slice(personOf(run).length + 1)(run);
}

/** A person, then a name no longer than any other the phone makes. */
export function isKitchenRunId(id: string): boolean {
  const { length } = runName(id);
  return isPersonId(personOf(id)) && length > 0 && length <= 64;
}

/**
 * What its question to the coach is set aside for. The word before the name
 * keeps it apart from a turn of the coach, which counts on the same allowance:
 * one name used for both would make the second free.
 */
export function questionOf(run: string): string {
  return `kitchen/${runName(run)}`;
}
