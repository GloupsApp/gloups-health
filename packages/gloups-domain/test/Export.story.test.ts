import { Story } from '@alchemy.run/domain/Story';
import { describe, it } from '@effect/vitest';
import * as DateTime from 'effect/DateTime';

import { TurnCancelled } from '../src/Coach/CancelTurn.command.ts';
import { ThreadCleared } from '../src/Coach/ClearThread.command.ts';
import { CoachThread } from '../src/Coach/CoachThread.aggregate.ts';
import { CoachTurn } from '../src/Coach/CoachTurn.aggregate.ts';
import { TurnFailed } from '../src/Coach/FailTurn.command.ts';
import { turnOf } from '../src/Coach/Turn.id.ts';
import { ExportCoach } from '../src/Export/ExportCoach.query.ts';
import { asked, one, said, two, wentBy } from './Coach.fixtures.ts';
import { asAlex, asSam, noon, sam } from './Day.fixtures.ts';
import { gloups } from './Gloups.fixtures.ts';

const three = turnOf(sam, 'three');
const thread = CoachThread.ref(sam);
const createdAt = DateTime.formatIso(DateTime.makeUnsafe(noon));
const question = (content: string) => ({ role: 'user', content, createdAt }) as const;
const answer = (content: string) => ({ role: 'assistant', content, createdAt }) as const;

/** An answer cut short, one stopped before a word, and one that never came. */
const spoken = [
  Story.clock(noon),
  asSam,
  Story.given(CoachTurn.ref(one), asked('Un ?'), TurnCancelled.make({ text: 'Une sou', unspent: [] })),
  Story.given(CoachTurn.ref(two), asked('Deux ?'), TurnCancelled.make({ text: '', unspent: [] })),
  Story.given(CoachTurn.ref(three), asked('Trois ?'), TurnFailed.make({ code: 'ai_failed', unspent: [] })),
  Story.given(thread, ...wentBy(one), ...wentBy(two), ...wentBy(three)),
] as const;

describe('ExportCoach', () => {
  it.effect('gives every question, and what was read of its answer, oldest first', () =>
    gloups()(
      ...spoken,
      Story.query(ExportCoach, {}, [[question('Un ?'), answer('Une sou')], [question('Deux ?')], [question('Trois ?')]]),
    ),
  );

  it.effect('goes a page at a time, without a gap or a repeat', () =>
    gloups()(
      ...spoken,
      Story.query(ExportCoach, {}, [[question('Un ?'), answer('Une sou')], [question('Deux ?')]], { take: 2 }),
      Story.query(ExportCoach, {}, [[question('Trois ?')]], { take: 2, after: two }),
      Story.query(ExportCoach, {}, [], { take: 2, after: three }),
    ),
  );

  it.effect('ends when the thread was cleared between two pages', () =>
    gloups()(
      ...spoken,
      Story.given(thread, ThreadCleared.make({ turns: [three, two, one] })),
      Story.given(CoachTurn.ref(turnOf(sam, 'four')), asked('Quatre ?'), said({ text: 'Quatre.' })),
      Story.given(thread, ...wentBy(turnOf(sam, 'four'))),
      Story.query(ExportCoach, {}, [], { after: two }),
    ),
  );

  it.effect("gives nobody else's", () => gloups()(...spoken, asAlex, Story.query(ExportCoach, {}, [])));
});
