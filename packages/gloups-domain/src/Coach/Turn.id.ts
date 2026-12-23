import { dual } from 'effect/Function';
import * as Schema from 'effect/Schema';
import * as Str from 'effect/String';

import { isPersonId, personOf } from '../owned.ts';
import { PersonId } from '../Person.id.ts';

/** One question to the coach and its answer: `<person>.<turn>`. The phone names the turn. */
export const TurnId = Schema.String.pipe(Schema.brand('TurnId'));
export type TurnId = typeof TurnId.Type;

export const turnOf: {
  (name: string): (person: PersonId) => TurnId;
  (person: PersonId, name: string): TurnId;
} = dual(2, (person: PersonId, name: string): TurnId => TurnId.make(`${person}.${name}`));

/** The name the phone gave it. */
export function nameOf(turn: string): string {
  return Str.slice(personOf(turn).length + 1)(turn);
}

/**
 * A person, then a name of letters, digits and dashes. Nothing else fits: the
 * question is set aside under this id, and one with a slash could be the name
 * of someone's analysis, given back in its place. Short, because the meals the
 * coach logs are named after it.
 */
export function isTurnId(id: string): boolean {
  return isPersonId(personOf(id)) && /^[A-Za-z0-9-]{1,40}$/.test(nameOf(id));
}

/** The meal a gesture of the turn logs: the coach's first is 0. */
export const coachMealId: {
  (place: number): (turn: TurnId) => string;
  (turn: TurnId, place: number): string;
} = dual(2, (turn: TurnId, place: number): string => `coach_${nameOf(turn)}_${place}`);

/** The meal the turn's plate becomes, always the same: a plate is on a day once. */
export function plateMealId(turn: TurnId): string {
  return `coach_${nameOf(turn)}_plate`;
}

/** The reading that estimates the plate, one name each time it is asked for. */
export const plateReadingId: {
  (time: number): (turn: TurnId) => string;
  (turn: TurnId, time: number): string;
} = dual(2, (turn: TurnId, time: number): string => `${plateMealId(turn)}_${time}`);

/** Whether a meal or a reading was named after a turn of the coach. */
export const isOfCoach: (id: string) => boolean = Str.startsWith('coach_');
