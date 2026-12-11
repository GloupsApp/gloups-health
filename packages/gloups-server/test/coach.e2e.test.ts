import { instant, requireRow } from './fixtures';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'bun:test';
import { type TestApi, makeTestApi, testEffect } from './test-api';
import { Array as Arr, Clock, DateTime, Deferred, Effect, Exit, Fiber, Option, String as Str } from 'effect';
import { HttpClient, HttpClientRequest } from 'effect/http';
import { eq, like } from 'drizzle-orm';
import * as tables from '../src/db/schema';
import { request, type TestRequest } from './http';
import { fromJson } from '../src/shared/domain/json';
import { dayKey, type Estimation } from '@gloups/contracts';
import type { Database } from '../src/db/database';
import { AgentStub } from './agent-stub';
import { signIn, emailFor } from './sign-in';

const cafeAuLait: Estimation = {
  title: 'Café au lait',
  mealType: 'snack',
  items: [
    {
      name: 'Café au lait',
      quantity: 200,
      unit: 'ml',
      grams: 200,
      ciqualCode: null,
      hidden: false,
      kcal: 90,
      proteinG: 4,
      carbG: 8,
      fatG: 4,
      fiberG: 1.2,
      alcoholG: 0,
      alternatives: [],
      confidence: 0.8,
    },
  ],
  uncertainty: 0.12,
  notFood: false,
  scale: '',
};

interface StreamedTurn {
  deltas: string[];
  /** The tools named on the way, in order. */
  statuses: string[];
  done: {
    text: string;
    meals: { id: string; title: string; totalKcal: number; action: string }[];
    lever: { weekOf: string; title: string; kind: string; target: number } | null;
    plate: { title: string; totalKcal: number } | null;
    messageId: string;
    quota: { remaining: number };
  } | null;
  error: string | null;
}

/** A frame's JSON; one the server did not write as JSON fails the test. */
const parse = (data: string) => fromJson(data).pipe(Effect.orDie);

/** The stream as the phone reads it: the pieces, then the finished turn. */
const read = Effect.fnUntraced(function* (body: string) {
  const turn: StreamedTurn = { deltas: [], statuses: [], done: null, error: null };

  for (const block of Str.split(body, '\n\n')) {
    const event = /^event: (.+)$/m.exec(block)?.[1];
    const data = /^data: (.+)$/m.exec(block)?.[1];
    if (event === undefined || data === undefined) continue;

    const value = yield* parse(data);
    if (event === 'delta') turn.deltas.push((value as { text: string }).text);
    if (event === 'status') turn.statuses.push((value as { tool: string }).tool);
    if (event === 'done') turn.done = value as StreamedTurn['done'];
    if (event === 'error') turn.error = (value as { code: string }).code;
  }

  return turn;
});

/** Where a part starts in a text, or -1 when the text lacks it. */
const position = (text: string, part: string) => Option.getOrElse(Str.indexOf(text, part), () => -1);

/** The turn a request to the coach streamed back, once it passed its checks. */
const turnOf = (sent: TestRequest) => sent.effect.pipe(Effect.flatMap((response) => read(response.text)));

describe('coach', () => {
  let app: TestApi;
  let db: Database['Service'];
  let claude: AgentStub;

  beforeAll(
    testEffect(function* () {
      claude = new AgentStub();
      // The coach logs a meal through the analysis path, which asks too.
      claude.next = cafeAuLait;
      app = yield* makeTestApi({ agent: claude });
      db = app.db;
    }),
  );

  // Each scenario starts from the same script, whatever the one before it left.
  beforeEach(() => {
    claude.next = cafeAuLait;
    claude.toolCalls = [];
    claude.reply = 'Rien à ajouter.';
    claude.results = [];
    claude.seen = [];
  });

  afterAll(
    testEffect(function* () {
      yield* app?.closeEffect(
        db
          .delete(tables.user)
          .where(like(tables.user.email, 'test-coach-%'))
          .pipe(Effect.andThen(db.delete(tables.analysisCache))),
      ) ?? Effect.void;
    }),
  );

  /** A synthetic person of its own: an empty thread, an empty journal and the whole free quota. */
  const freshUser = Effect.fnUntraced(function* (label: string) {
    const session = yield* signIn(app.url, `test-coach-${label}`);
    const { accessToken, userId } = session.body;
    const auth = () => ({ Authorization: `Bearer ${accessToken}` });
    // The suite reads the coach's own words in French, the language of its stubs.
    const ask = (text: string) =>
      request(app.url)
        .post('/coach/messages')
        .set({ ...auth(), 'accept-language': 'fr' })
        .send({ text });
    return { auth, userId, ask };
  });

  /** A turn in which the coach notes a café au lait, then a script left blank for what follows. */
  const logCafe = Effect.fnUntraced(function* (
    person: Effect.Success<ReturnType<typeof freshUser>>,
    input: Record<string, unknown> = { description: 'un café au lait' },
  ) {
    claude.next = cafeAuLait;
    claude.toolCalls = [{ name: 'log_meal', input }];
    claude.reply = "C'est noté.";
    const turn = yield* turnOf(person.ask('note-moi un café au lait').expect(200));
    claude.toolCalls = [];
    claude.seen = [];
    return requireRow(turn.done?.meals[0]);
  });

  it(
    'answers a plain question, in pieces, then whole',
    testEffect(function* () {
      const { ask } = yield* freshUser('plain');
      claude.reply = "Il te reste 950 kcal, c'est confortable.";

      const turn = yield* turnOf(ask("J'ai quoi comme marge ce soir ?").expect(200));

      expect(turn.deltas.length).toBeGreaterThan(1);
      expect(Arr.join(turn.deltas, '')).toBe(claude.reply);
      expect(turn.done?.text).toContain('950');
      expect(turn.done?.meals).toEqual([]);
      expect(turn.done?.quota.remaining).toBe(9);
    }),
  );

  it(
    'keeps both sides of the exchange',
    testEffect(function* () {
      const { auth, ask } = yield* freshUser('both-sides');
      yield* ask("J'ai quoi comme marge ce soir ?").expect(200);
      const response = yield* request(app.url).get('/coach/messages').set(auth()).expect(200);

      expect(response.body.messages).toHaveLength(2);
      expect(response.body.messages[0].role).toBe('user');
      expect(response.body.messages[1].role).toBe('assistant');
    }),
  );

  it(
    'keeps the coach turn when the client disconnects before the first event',
    testEffect(function* () {
      const fresh = yield* signIn(app.url, 'test-coach-abort');
      const authorization = `Bearer ${fresh.body.accessToken}`;
      const started = Deferred.makeUnsafe<void>();
      const proceed = Deferred.makeUnsafe<void>();
      const reply = Str.trim(Str.repeat('Voici une réponse en plusieurs morceaux. ', 15));
      const previousReply = claude.reply;
      claude.reply = reply;
      claude.beforeConversation = Deferred.succeed(started, undefined).pipe(Effect.andThen(Deferred.await(proceed)));

      // Interrupting the request aborts it, as the phone hanging up would.
      const sending = yield* HttpClientRequest.post(`${app.url}/coach/messages`).pipe(
        HttpClientRequest.setHeader('authorization', authorization),
        HttpClientRequest.bodyJsonUnsafe({ text: 'Que reste-t-il pour le dîner ?' }),
        HttpClient.execute,
        Effect.timeout(3_000),
        Effect.orElseSucceed(() => null),
        Effect.forkChild,
      );

      yield* Effect.gen(function* () {
        yield* Deferred.await(started).pipe(
          Effect.raceFirst(
            Fiber.await(sending).pipe(
              Effect.andThen(Effect.die(new Error('The connection ended before coach preflight'))),
            ),
          ),
        );
        yield* Fiber.interrupt(sending);
        const exit = yield* Fiber.await(sending);
        expect(Exit.isSuccess(exit) ? exit.value : null).toBeNull();
        yield* Deferred.succeed(proceed, undefined);

        let messages: unknown;
        for (let attempt = 0; attempt < 60; attempt += 1) {
          const history = yield* request(app.url).get('/coach/messages').set({ authorization }).expect(200);
          if (Arr.isArray(history.body.messages) && history.body.messages.length === 2) {
            messages = history.body.messages;
            break;
          }
          yield* Effect.sleep(50);
        }
        expect(messages).toMatchObject([{ role: 'user' }, { role: 'assistant', content: reply }]);
      }).pipe(
        Effect.ensuring(
          Fiber.interrupt(sending).pipe(
            Effect.andThen(Deferred.succeed(proceed, undefined)),
            Effect.andThen(
              Effect.sync(() => {
                claude.beforeConversation = Effect.void;
                claude.reply = previousReply;
              }),
            ),
          ),
        ),
      );
    }),
    8_000,
  );

  it(
    'carries the recent exchange, labelled, with the question last',
    testEffect(function* () {
      const { ask } = yield* freshUser('recent');
      claude.reply = "Il te reste 950 kcal, c'est confortable.";
      yield* ask("J'ai quoi comme marge ce soir ?").expect(200);
      claude.reply = 'Oui, ça rentre.';
      yield* ask("et si j'en reprends une part ?").expect(200);

      expect(claude.lastPrompt).toContain('Ce que vous vous êtes déjà dit');
      expect(claude.lastPrompt).toContain("Elle: J'ai quoi comme marge ce soir ?");
      expect(claude.lastPrompt).toContain('Toi: Il te reste 950 kcal');
      // The question is the last thing the model reads, and it is named as one.
      expect(position(claude.lastPrompt, 'Sa question:')).toBeGreaterThan(
        position(claude.lastPrompt, 'Où elle en est:'),
      );
    }),
  );

  it(
    'keeps the thread short enough that the day stays in the prompt',
    testEffect(function* () {
      const fresh = yield* signIn(app.url, 'test-coach-window');
      const theirAuth = { Authorization: `Bearer ${fresh.body.accessToken}` };

      claude.reply = Str.repeat('x', 2600);
      yield* request(app.url)
        .post('/coach/messages')
        .set(theirAuth)
        .send({ text: 'une premiere question' })
        .expect(200);

      claude.reply = 'Court.';
      yield* request(app.url)
        .post('/coach/messages')
        .set(theirAuth)
        .send({ text: 'une deuxieme question' })
        .expect(200);

      // The long answer does not fit the window, so the thread falls off rather
      // than crowding out the figures the coach answers from.
      expect(claude.lastPrompt).not.toContain(Str.repeat('x', 2600));
      expect(claude.lastPrompt).not.toContain('Ce que vous vous êtes déjà dit');
      expect(claude.lastPrompt).toContain('Objectif du jour:');
      expect(claude.lastPrompt).toContain('Sa question:\n\nune deuxieme question');
    }),
  );

  it(
    'shows the end of a long conversation, not its beginning',
    testEffect(function* () {
      const fresh = yield* signIn(app.url, 'test-coach-long');
      const userRow = yield* Effect.map(
        db.query.user.findFirst({ where: { email: emailFor('test-coach-long') } }),
        requireRow,
      );

      const start = DateTime.makeUnsafe('2026-08-01T08:00:00.000Z');
      yield* db.insert(tables.coachMessage).values(
        Arr.makeBy(60, (at) => ({
          userId: userRow.id,
          role: at % 2 === 0 ? 'user' : 'assistant',
          content: `message ${at}`,
          createdAt: start.pipe(DateTime.add({ minutes: at }), DateTime.toDateUtc),
        })),
      );

      const response = yield* request(app.url)
        .get('/coach/messages')
        .set({ Authorization: `Bearer ${fresh.body.accessToken}` })
        .expect(200);

      expect(response.body.messages).toHaveLength(50);
      expect(response.body.messages[0].content).toBe('message 10');
      expect(response.body.messages.at(-1).content).toBe('message 59');
    }),
  );

  it(
    'logs a meal when asked, and says which one',
    testEffect(function* () {
      const { userId, ask } = yield* freshUser('log');
      claude.toolCalls = [{ name: 'log_meal', input: { description: 'un café au lait' } }];
      claude.reply = "C'est noté.";

      const turn = yield* turnOf(ask('note-moi un café au lait').expect(200));

      expect(turn.done?.meals[0]?.title).toBe('Café au lait');
      expect(turn.done?.meals[0]?.totalKcal).toBe(90);
      // The meal comes back whole, so the bubble can open it.
      expect(turn.done?.meals[0]?.id).toEqual(expect.any(String));
      expect(claude.seen).toContain('log_meal');

      const stored = yield* db.query.meal.findMany({ where: { userId } });
      expect(stored).toHaveLength(1);
    }),
  );

  it(
    'announces the meal it logged',
    testEffect(function* () {
      const person = yield* freshUser('announce');
      const { ask } = person;
      yield* logCafe(person);
      // Asked for minutes after the café au lait, and noted as its own snack.
      claude.next = {
        title: 'Carreau de chocolat',
        mealType: 'snack',
        items: [
          {
            name: 'Carreau de chocolat noir',
            quantity: 2,
            unit: 'carreau',
            grams: 20,
            ciqualCode: null,
            hidden: false,
            kcal: 110,
            proteinG: 1.5,
            carbG: 9,
            fatG: 7,
            fiberG: 2,
            alcoholG: 0,
            alternatives: [],
            confidence: 0.9,
          },
        ],
        uncertainty: 0.1,
        notFood: false,
        scale: '',
      };
      claude.toolCalls = [{ name: 'log_meal', input: { description: 'deux carreaux de chocolat' } }];
      claude.reply = 'Noté.';

      const turn = yield* turnOf(ask('note-moi deux carreaux de chocolat').expect(200));

      expect(turn.done?.meals[0]?.title).toBe('Carreau de chocolat');
      expect(turn.done?.meals[0]?.totalKcal).toBe(110);
    }),
  );

  it(
    'corrects the last meal when asked to change it',
    testEffect(function* () {
      const person = yield* freshUser('correct');
      const { ask } = person;
      yield* logCafe(person);
      claude.next = cafeAuLait;
      claude.toolCalls = [{ name: 'fix_meal', input: { correction: 'sans le chocolat finalement' } }];
      claude.reply = 'Corrigé.';

      const turn = yield* turnOf(ask('enlève le chocolat de mon café').expect(200));

      expect(claude.seen).toContain('fix_meal');
      expect(turn.done?.meals[0]?.title).toBe('Café au lait');
    }),
  );

  it(
    'reads further back when the question needs it',
    testEffect(function* () {
      const { ask } = yield* freshUser('further');
      claude.toolCalls = [{ name: 'read_days', input: { days: 30 } }];
      claude.reply = 'Sur trente jours tu es plutôt régulier.';

      const turn = yield* turnOf(ask('et sur le mois dernier ?').expect(200));
      expect(turn.done?.text).toContain('trente jours');
      expect(claude.seen).toContain('read_days');
    }),
  );

  it(
    'sees the scale month by month, and week by week when it asks',
    testEffect(function* () {
      const { userId, ask } = yield* freshUser('scale');
      const daysAgo = (days: number, now: number) => DateTime.makeUnsafe(now - days * 86_400_000);
      const now = yield* Clock.currentTimeMillis;
      yield* db.insert(tables.weightEntry).values([
        { userId, measuredAt: DateTime.toDateUtc(daysAgo(400, now)), kg: 82 },
        { userId, measuredAt: DateTime.toDateUtc(daysAgo(20, now)), kg: 75 },
        { userId, measuredAt: DateTime.toDateUtc(daysAgo(19, now)), kg: 76 },
      ]);
      claude.toolCalls = [{ name: 'read_weights', input: { weeks: 8 } }];
      claude.results = [];

      yield* ask("j'en suis où depuis l'an dernier ?").expect(200);

      const later = yield* Clock.currentTimeMillis;
      const yearAgo = daysAgo(400, later).pipe(DateTime.formatIso, Str.slice(0, 7));
      expect(claude.lastPrompt).toContain('Son poids, moyenne par mois:');
      expect(claude.lastPrompt).toContain(`- ${yearAgo}: 82 kg`);
      expect(claude.results[0]).toContain('semaine du');
      expect(claude.results[0]).not.toContain('82 kg');
    }),
  );

  it(
    'says something rather than nothing when the turn comes back empty',
    testEffect(function* () {
      const { ask } = yield* freshUser('empty-turn');
      // The SDK caps the rounds itself; a turn that ran out of them answers with
      // no text, and the person must not be handed a blank bubble.
      claude.toolCalls = [];
      claude.reply = '';

      const turn = yield* turnOf(ask('boucle infinie ?').expect(200));
      expect(turn.deltas).toHaveLength(0);
      expect(turn.done?.text).toContain('reformule');
    }),
  );

  describe('acting on the journal', () => {
    it(
      'notes a meal on the day she says, and confirms it when the turn says nothing',
      testEffect(function* () {
        const { ask: theirAsk } = yield* freshUser('journal-day');
        claude.next = cafeAuLait;
        claude.toolCalls = [
          { name: 'log_meal', input: { description: 'un café au lait hier matin', daysAgo: 1, time: '08:30' } },
        ];
        claude.reply = '';

        const turn = yield* turnOf(theirAsk("note-moi le café au lait d'hier matin").expect(200));

        expect(turn.done?.text).toContain('Café au lait noté');
        const meal = yield* Effect.map(db.query.meal.findFirst({ where: { id: turn.done!.meals[0].id } }), requireRow);
        const now = yield* Clock.currentTimeMillis;
        const yesterday = DateTime.toDateUtc(DateTime.makeUnsafe(now - 86_400_000));
        expect(dayKey(meal.eatenAt, 'Europe/Paris')).toBe(dayKey(yesterday, 'Europe/Paris'));
      }),
    );

    it(
      'keeps every meal of a turn, and shows today with ids and the long view',
      testEffect(function* () {
        const { ask: theirAsk } = yield* freshUser('journal-turn');
        claude.next = cafeAuLait;
        claude.toolCalls = [
          { name: 'log_meal', input: { description: 'un café au lait' } },
          { name: 'log_meal', input: { description: 'un grand café au lait' } },
        ];
        claude.reply = 'Les deux sont notés.';

        const turn = yield* turnOf(theirAsk('note-moi deux cafés au lait').expect(200));
        expect(turn.done?.meals).toHaveLength(2);

        claude.toolCalls = [];
        claude.reply = 'Ça avance.';
        yield* theirAsk('je suis sur la bonne voie ?').expect(200);
        expect(claude.lastPrompt).toContain(`(id ${turn.done!.meals[0].id})`);
        expect(claude.lastPrompt).toContain("Vue d'ensemble:");
        expect(claude.lastPrompt).toContain('Régularité:');
        // What the earlier turn did travels with its words.
        expect(claude.lastPrompt).toContain('[noté: Café au lait, 90 kcal');
      }),
    );

    it(
      'answers rather than fails when the free analyses of the day are spent',
      testEffect(function* () {
        const person = yield* freshUser('journal-spent');
        const { userId: theirId, ask: theirAsk } = person;
        yield* logCafe(person);
        // The free analyses of the day are spent: putting the café right needs one more.
        const now = yield* DateTime.now;
        const today = now.pipe(DateTime.startOf('day'), DateTime.toDateUtc);
        yield* db.update(tables.user).set({ quotaDate: today, quotaUsed: 3 }).where(eq(tables.user.id, theirId));
        claude.toolCalls = [{ name: 'fix_meal', input: { correction: 'sans sucre' } }];
        claude.results = [];
        claude.reply = "Je n'ai pas pu le corriger aujourd'hui.";

        const turn = yield* turnOf(theirAsk('enlève le sucre').expect(200));
        expect(turn.done?.meals).toEqual([]);
        expect(claude.results[0]).toContain("Plus d'analyse gratuite");
      }),
    );

    it(
      'puts right the meal it is pointed at rather than the last one',
      testEffect(function* () {
        const person = yield* freshUser('journal-pointed');
        const { userId: theirId, ask: theirAsk } = person;
        // Yesterday's café, then today's: the one pointed at is not the last.
        yield* logCafe(person, { description: 'un café au lait hier matin', daysAgo: 1, time: '08:30' });
        yield* logCafe(person);
        const [first] = yield* db.query.meal.findMany({
          where: { userId: theirId },
          orderBy: { eatenAt: 'asc' },
          columns: { id: true },
        });
        claude.next = cafeAuLait;
        claude.toolCalls = [{ name: 'fix_meal', input: { correction: 'avec du lait demi-écrémé', mealId: first.id } }];
        claude.reply = 'Corrigé.';

        const turn = yield* turnOf(theirAsk("le café d'hier, c'était du demi-écrémé").expect(200));
        expect(turn.done?.meals[0]).toMatchObject({ id: first.id, action: 'fixed' });
      }),
    );

    it(
      'portions out a plate, then notes it once from the thread',
      testEffect(function* () {
        const { auth, ask: theirAsk } = yield* freshUser('journal-plate');
        const theirs = auth();
        claude.toolCalls = [
          {
            name: 'show_plate',
            input: {
              title: 'Ton dîner',
              items: [
                { name: 'patate douce rôtie', quantity: '250 g' },
                { name: 'feta', quantity: '30 g' },
              ],
              totalKcal: 520,
              proteinG: 40,
            },
          },
        ];
        claude.reply = 'Une assiette qui tient dans ta soirée.';

        const turn = yield* turnOf(theirAsk('les bonnes quantités pour ce soir ?').expect(200));
        // The phone hears which tool is at work before the answer arrives.
        expect(turn.statuses).toEqual(['show_plate']);
        expect(turn.done?.plate).toMatchObject({ title: 'Ton dîner', totalKcal: 520 });
        const messageId = turn.done!.messageId;

        claude.next = cafeAuLait;
        const noted = yield* request(app.url).post(`/coach/messages/${messageId}/plate`).set(theirs).expect(201);
        expect(noted.body.meal).toMatchObject({ action: 'logged', title: 'Café au lait' });
        // A second tap does not note it twice.
        const again = yield* request(app.url).post(`/coach/messages/${messageId}/plate`).set(theirs).expect(201);
        expect(again.body.meal.id).toBe(noted.body.meal.id);

        const thread = yield* request(app.url).get('/coach/messages').set(theirs).expect(200);
        const answer = thread.body.messages.find((message: { id: string }) => message.id === messageId);
        expect(answer.plate.mealId).toBe(noted.body.meal.id);
        expect(answer.meals).toHaveLength(1);
      }),
    );

    it(
      'takes a meal out, and the thread remembers the addition as undone',
      testEffect(function* () {
        const person = yield* freshUser('journal-remove');
        const { auth, userId: theirId, ask: theirAsk } = person;
        const theirs = auth();
        yield* logCafe(person);
        const latest = yield* Effect.map(
          db.query.meal.findFirst({ where: { userId: theirId }, orderBy: { eatenAt: 'desc' }, columns: { id: true } }),
          requireRow,
        );
        claude.toolCalls = [{ name: 'remove_meal', input: {} }];
        claude.reply = 'Retiré.';

        const turn = yield* turnOf(theirAsk("enlève le dernier, je ne l'ai pas bu").expect(200));
        expect(turn.done?.meals[0]).toMatchObject({ id: latest.id, action: 'removed' });
        expect(
          yield* Effect.map(db.query.meal.findFirst({ where: { id: latest.id } }), (row) => row ?? null),
        ).toBeNull();

        const thread = yield* request(app.url).get('/coach/messages').set(theirs).expect(200);
        const added = thread.body.messages
          .flatMap((message: { meals: { id: string; action: string; undone?: boolean }[] }) => message.meals)
          .find((meal: { id: string; action: string }) => meal.id === latest.id && meal.action === 'logged');
        expect(added.undone).toBe(true);
      }),
    );
  });

  it(
    "fixes the week's lever, shows it on the thread and tallies it in the prompt",
    testEffect(function* () {
      const { auth, ask } = yield* freshUser('lever');
      claude.toolCalls = [
        { name: 'set_lever', input: { title: '90 g de protéines par jour', kind: 'protein', target: 90 } },
      ];
      claude.reply = 'Va pour 90 g de protéines par jour cette semaine.';

      const turn = yield* turnOf(ask('ok, je tente les protéines').expect(200));
      expect(turn.done?.lever).toMatchObject({ title: '90 g de protéines par jour', kind: 'protein', target: 90 });

      const thread = yield* request(app.url).get('/coach/messages').set(auth()).expect(200);
      expect(thread.body.lever.weekOf).toBe(turn.done!.lever!.weekOf);

      claude.toolCalls = [];
      claude.reply = 'Tu tiens bon.';
      yield* ask('je tiens mon levier ?').expect(200);
      expect(claude.lastPrompt).toContain('Défi de cette semaine: 90 g de protéines par jour');
    }),
  );

  it(
    'keeps a thread in the order it was said, even within one millisecond',
    testEffect(function* () {
      const fresh = yield* signIn(app.url, 'test-coach-same-instant');
      const at = instant('2026-11-05T12:00:00.000Z');
      const said = Arr.makeBy(40, (index) => ({
        userId: fresh.body.userId as string,
        role: index % 2 === 0 ? 'user' : 'assistant',
        content: `message ${index}`,
        createdAt: at,
      }));
      // One at a time, as a thread is written, so the rows hold their true order.
      for (const message of said) {
        yield* db.insert(tables.coachMessage).values(message);
      }

      const response = yield* request(app.url)
        .get('/coach/messages')
        .set({ Authorization: `Bearer ${fresh.body.accessToken}` })
        .expect(200);

      expect(response.body.messages.map((message: { content: string }) => message.content)).toEqual(
        Arr.map(said, ({ content }) => content),
      );
    }),
  );

  it(
    'refuses once the weekly quota is spent',
    testEffect(function* () {
      const { userId, ask } = yield* freshUser('weekly-quota');
      yield* db
        .update(tables.user)
        .set({ coachUsed: 10, coachWeek: startOfWeek(yield* DateTime.now) })
        .where(eq(tables.user.id, userId));

      const response = yield* ask('encore une question').expect(403);
      expect(response.body.code).toBe('quota_exhausted');
    }),
  );

  it(
    'rejects an empty question',
    testEffect(function* () {
      const { auth } = yield* freshUser('empty-question');
      yield* request(app.url).post('/coach/messages').set(auth()).send({ text: '' }).expect(400);
    }),
  );
});

/** Midnight UTC on the Monday of the week. */
function startOfWeek(now: DateTime.Utc): Date {
  return now.pipe(DateTime.startOf('week', { weekStartsOn: 1 }), DateTime.toDateUtc);
}
