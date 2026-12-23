import type * as Aggregate from '@alchemy.run/domain/Aggregate';
import { expect, it } from '@effect/vitest';
import * as Arr from 'effect/Array';
import * as Effect from 'effect/Effect';

import { Cooking } from '../src/Kitchen/Cooking.aggregate.ts';
import { Favorites } from '../src/Kitchen/Favorites.aggregate.ts';
import { KitchenRun } from '../src/Kitchen/KitchenRun.aggregate.ts';
import { ShoppingList } from '../src/Kitchen/ShoppingList.aggregate.ts';
import { dealBoxes, replaceDish } from '../src/rules/batch.ts';
import { brokenRules } from './broken-rules.ts';

/**
 * They compare the names of foods whatever their case, which the prover does not
 * follow. `Kitchen.shopping.test.ts` holds `StockUp` to the same rules at random,
 * and no rule of `Cooking` but its schema is about `RedraftDish`.
 */
const UNFOLLOWED = /: (Unknown|NotTranslated) for (StockUp|RedraftDish)\b/;

const kept = (aggregate: Aggregate.Any, opaque: Parameters<typeof brokenRules>[1]['opaque'] = []) =>
  Effect.gen(function* () {
    const source = new URL(`../src/Kitchen/${aggregate.aggregateName}.aggregate.ts`, import.meta.url);
    const broken = yield* brokenRules(aggregate, { source, opaque });
    // Not followed is all it is forgiven: a rule the prover sees broken fails here.
    expect(Arr.filter(broken, (line) => !UNFOLLOWED.test(line))).toEqual([]);
  });

it.effect('a shopping list keeps its rules after each of its commands', () => kept(ShoppingList));
it.effect('favourites keep theirs', () => kept(Favorites));
// It sorts dates as words, which the prover has no model for, and nothing here reads what it deals.
it.effect('a cooking session keeps its shape', () => kept(Cooking, [dealBoxes, replaceDish]));
it.effect('a run keeps its rules', () => kept(KitchenRun));
