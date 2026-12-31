import { expect, it } from 'bun:test';
import { Array as Arr, Option, Struct } from 'effect';
import { differences, oldExport } from '../../scripts/import-neon/old-export.ts';
import { peopleOf } from '../../scripts/import-neon/people.ts';
import type { RawRow } from '../../scripts/import-neon/source.ts';
import { ada, bob, golden, sourceOf } from './people.ts';

/*
 * The export this package works out from rows, held against the file the old
 * server itself gave of the same two people.
 */

const NOW = Date.parse('2026-12-24T00:00:00.000Z');

/** Their ways in are not among the captured rows. */
const signIn = [
  { userId: ada, providerId: 'credential', createdAt: '2026-10-02T06:12:13.456Z' },
  { userId: ada, providerId: 'apple', createdAt: '2026-10-03T06:12:13.456Z' },
];
const moved = (id: string) =>
  Option.getOrThrow(Arr.findFirst(peopleOf(sourceOf({ ...golden.rows, account: signIn })), (one) => one.id === id));
const listOf = (value: unknown) => value as readonly RawRow[];

it.each([ada, bob])('is the file the old server gave of %s, but for what it left out', (id) => {
  const { exportedAt: _then, ...given } = golden.people[id]?.export ?? {};
  const worked = oldExport({ person: moved(id), now: NOW });
  const apart = ['meals', 'plannedMeals', 'favorites'] as const;
  expect<unknown>(Struct.omit(worked, apart)).toEqual(Struct.omit(given, apart));
  // Its scanned drink had no ethanol, and its older rows lack a field or two.
  expect(Arr.map(listOf(worked.meals), Struct.omit(['alcoholG']))).toEqual(Arr.map(listOf(given['meals']), Struct.omit(['alcoholG'])));
  expect(worked.plannedMeals).toMatchObject(listOf(given['plannedMeals']));
  expect(worked.favorites).toMatchObject(listOf(given['favorites']));
});

it('takes the ethanol of a drink from its line', () => {
  const drinks = Arr.filter(listOf(oldExport({ person: moved(ada), now: NOW }).meals), ({ alcoholG }) => alcoholG !== 0);
  expect(drinks).toMatchObject([{ source: 'BARCODE', alcoholG: 12.5 }]);
});

it('takes a plan that has run out for free, as the old server did', () => {
  const plan = (expiresAt: string) => {
    const person = moved(ada);
    const rows = { ...person.rows, user: { ...person.rows.user, tier: 'paid' }, subscription: [{ expiresAt }] };
    return oldExport({ person: { ...person, rows }, now: NOW }).account;
  };
  expect(plan('2026-12-23T00:00:00.000Z')).toMatchObject({ tier: 'FREE' });
  expect(plan('2026-12-25T00:00:00.000Z')).toMatchObject({ tier: 'PAID' });
});

it('says which parts differ and in how many entries, never what they hold', () => {
  const old = { weighIns: [{ kg: 63.4, at: 1 }, { at: 2, kg: 64 }, { at: 2, kg: 64 }], profile: null, kitchen: { diet: 'vegan' } };
  const from = (now: Readonly<Record<string, unknown>>) => differences({ old, now });
  expect(from({ ...old, weighIns: [{ at: 2, kg: 64 }, { at: 1, kg: 63.4 }, { at: 2, kg: 64 }] })).toEqual([]);
  expect(from({ ...old, weighIns: [{ at: 1, kg: 63.4 }, { at: 2, kg: 64 }] })).toEqual(['weighIns (1 of 3, now 2)']);
  expect(from({ ...old, weighIns: [...old.weighIns, { at: 3, kg: 1 }] })).toEqual(['weighIns (0 of 3, now 4)']);
  expect(from({ ...old, kitchen: { diet: 'halal' } })).toEqual(['kitchen (1 of 1, now 1)']);
  expect(from({ profile: null, kitchen: old.kitchen })).toEqual(['weighIns (3 of 3, now 1)']);
});
