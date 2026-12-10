import { requireRow } from './fixtures';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'bun:test';
import { startTestApi, type TestApi } from './test-api';
import { Deferred, Effect } from 'effect';
import { eq, like } from 'drizzle-orm';
import * as tables from '../src/db/schema';
import { request } from './http';
import { dayKey, type Estimation } from '@gloups/contracts';
import type { Database } from '../src/db/database';
import { AgentStub } from './agent-stub';
import { signInAs, emailFor } from './sign-in';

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

/** The stream as the phone reads it: the pieces, then the finished turn. */
function read(body: string): StreamedTurn {
  const turn: StreamedTurn = { deltas: [], statuses: [], done: null, error: null };

  for (const block of body.split('\n\n')) {
    const event = /^event: (.+)$/m.exec(block)?.[1];
    const data = /^data: (.+)$/m.exec(block)?.[1];
    if (event === undefined || data === undefined) continue;

    if (event === 'delta') turn.deltas.push(JSON.parse(data).text as string);
    if (event === 'status') turn.statuses.push(JSON.parse(data).tool as string);
    if (event === 'done') turn.done = JSON.parse(data);
    if (event === 'error') turn.error = JSON.parse(data).code as string;
  }

  return turn;
}

describe('coach', () => {
  let app: TestApi;
  let db: Database['Service'];
  let claude: AgentStub;

  beforeAll(async () => {
    claude = new AgentStub();
    // The coach logs a meal through the analysis path, which asks too.
    claude.next = cafeAuLait;
    app = await startTestApi(claude);
    db = app.db;
  });

  // Each scenario starts from the same script, whatever the one before it left.
  beforeEach(() => {
    claude.next = cafeAuLait;
    claude.toolCalls = [];
    claude.reply = 'Rien à ajouter.';
    claude.results = [];
    claude.seen = [];
  });

  afterAll(async () => {
    await app?.close(async () => {
      await Effect.runPromise(db.delete(tables.user).where(like(tables.user.email, 'test-coach-%')));
      await Effect.runPromise(db.delete(tables.analysisCache));
    });
  });

  /** A synthetic person of its own: an empty thread, an empty journal and the whole free quota. */
  const freshUser = async (label: string) => {
    const { accessToken, userId } = (await signInAs(app.url, `test-coach-${label}`)).body;
    const auth = () => ({ Authorization: `Bearer ${accessToken}` });
    // The suite reads the coach's own words in French, the language of its stubs.
    const ask = (text: string) =>
      request(app.url).post('/coach/messages').set({ ...auth(), 'accept-language': 'fr' }).send({ text });
    return { auth, userId, ask };
  };

  /** A turn in which the coach notes a café au lait, then a script left blank for what follows. */
  const logCafe = async (
    person: Awaited<ReturnType<typeof freshUser>>,
    input: Record<string, unknown> = { description: 'un café au lait' },
  ) => {
    claude.next = cafeAuLait;
    claude.toolCalls = [{ name: 'log_meal', input }];
    claude.reply = "C'est noté.";
    const turn = read((await person.ask('note-moi un café au lait').expect(200)).text);
    claude.toolCalls = [];
    claude.seen = [];
    return requireRow(turn.done?.meals[0]);
  };

  it('answers a plain question, in pieces, then whole', async () => {
    const { ask } = await freshUser('plain');
    claude.reply = "Il te reste 950 kcal, c'est confortable.";

    const turn = read((await ask("J'ai quoi comme marge ce soir ?").expect(200)).text);

    expect(turn.deltas.length).toBeGreaterThan(1);
    expect(turn.deltas.join('')).toBe(claude.reply);
    expect(turn.done?.text).toContain('950');
    expect(turn.done?.meals).toEqual([]);
    expect(turn.done?.quota.remaining).toBe(9);
  });

  it('keeps both sides of the exchange', async () => {
    const { auth, ask } = await freshUser('both-sides');
    await ask("J'ai quoi comme marge ce soir ?").expect(200);
    const response = await request(app.url).get('/coach/messages').set(auth()).expect(200);

    expect(response.body.messages).toHaveLength(2);
    expect(response.body.messages[0].role).toBe('user');
    expect(response.body.messages[1].role).toBe('assistant');
  });

  it('keeps the coach turn when the client disconnects before the first event', async () => {
    const fresh = await signInAs(app.url, 'test-coach-abort');
    const authorization = `Bearer ${fresh.body.accessToken}`;
    const controller = new AbortController();
    const started = Deferred.makeUnsafe<void>();
    const proceed = Deferred.makeUnsafe<void>();
    const reply = 'Voici une réponse en plusieurs morceaux. '.repeat(15).trim();
    const previousReply = claude.reply;
    claude.reply = reply;
    claude.beforeConversation = Deferred.succeed(started, undefined).pipe(Effect.andThen(Deferred.await(proceed)));

    const response = fetch(`${app.url}/coach/messages`, {
      method: 'POST',
      headers: { authorization, 'content-type': 'application/json' },
      body: JSON.stringify({ text: 'Que reste-t-il pour le dîner ?' }),
      signal: AbortSignal.any([controller.signal, AbortSignal.timeout(3_000)]),
    }).then((value) => value, () => null);

    try {
      await Promise.race([
        Effect.runPromise(Deferred.await(started)),
        response.then(() => {
          throw new Error('The connection ended before coach preflight');
        }),
      ]);
      controller.abort();
      expect(await response).toBeNull();
      await Effect.runPromise(Deferred.succeed(proceed, undefined));

      let messages: unknown;
      for (let attempt = 0; attempt < 60; attempt += 1) {
        const history = await request(app.url).get('/coach/messages').set({ authorization }).expect(200);
        if (Array.isArray(history.body.messages) && history.body.messages.length === 2) {
          messages = history.body.messages;
          break;
        }
        await Bun.sleep(50);
      }
      expect(messages).toMatchObject([{ role: 'user' }, { role: 'assistant', content: reply }]);
    } finally {
      controller.abort();
      await Effect.runPromise(Deferred.succeed(proceed, undefined));
      claude.beforeConversation = Effect.void;
      claude.reply = previousReply;
    }
  }, 8_000);

  it('carries the recent exchange, labelled, with the question last', async () => {
    const { ask } = await freshUser('recent');
    claude.reply = "Il te reste 950 kcal, c'est confortable.";
    await ask("J'ai quoi comme marge ce soir ?").expect(200);
    claude.reply = 'Oui, ça rentre.';
    await ask("et si j'en reprends une part ?").expect(200);

    expect(claude.lastPrompt).toContain('Ce que vous vous êtes déjà dit');
    expect(claude.lastPrompt).toContain("Elle: J'ai quoi comme marge ce soir ?");
    expect(claude.lastPrompt).toContain('Toi: Il te reste 950 kcal');
    // The question is the last thing the model reads, and it is named as one.
    expect(claude.lastPrompt.indexOf('Sa question:')).toBeGreaterThan(claude.lastPrompt.indexOf('Où elle en est:'));
  });

  it('keeps the thread short enough that the day stays in the prompt', async () => {
    const fresh = await signInAs(app.url, 'test-coach-window');
    const theirAuth = { Authorization: `Bearer ${fresh.body.accessToken}` };

    claude.reply = 'x'.repeat(2600);
    await request(app.url).post('/coach/messages').set(theirAuth).send({ text: 'une premiere question' }).expect(200);

    claude.reply = 'Court.';
    await request(app.url).post('/coach/messages').set(theirAuth).send({ text: 'une deuxieme question' }).expect(200);

    // The long answer does not fit the window, so the thread falls off rather
    // than crowding out the figures the coach answers from.
    expect(claude.lastPrompt).not.toContain('x'.repeat(2600));
    expect(claude.lastPrompt).not.toContain('Ce que vous vous êtes déjà dit');
    expect(claude.lastPrompt).toContain('Objectif du jour:');
    expect(claude.lastPrompt).toContain('Sa question:\n\nune deuxieme question');
  });

  it('shows the end of a long conversation, not its beginning', async () => {
    const fresh = await signInAs(app.url, 'test-coach-long');
    const userRow = await Effect.runPromise(
      Effect.map(db.query.user.findFirst({ where: { email: emailFor('test-coach-long') } }), requireRow),
    );

    const start = new Date('2026-08-01T08:00:00.000Z');
    await Effect.runPromise(
      db.insert(tables.coachMessage).values(
        Array.from({ length: 60 }, (_, at) => ({
          userId: userRow.id,
          role: at % 2 === 0 ? 'user' : 'assistant',
          content: `message ${at}`,
          createdAt: new Date(start.getTime() + at * 60_000),
        })),
      ),
    );

    const response = await request(app.url)
      .get('/coach/messages')
      .set({ Authorization: `Bearer ${fresh.body.accessToken}` })
      .expect(200);

    expect(response.body.messages).toHaveLength(50);
    expect(response.body.messages[0].content).toBe('message 10');
    expect(response.body.messages.at(-1).content).toBe('message 59');
  });

  it('logs a meal when asked, and says which one', async () => {
    const { userId, ask } = await freshUser('log');
    claude.toolCalls = [{ name: 'log_meal', input: { description: 'un café au lait' } }];
    claude.reply = "C'est noté.";

    const turn = read((await ask('note-moi un café au lait').expect(200)).text);

    expect(turn.done?.meals[0]?.title).toBe('Café au lait');
    expect(turn.done?.meals[0]?.totalKcal).toBe(90);
    // The meal comes back whole, so the bubble can open it.
    expect(turn.done?.meals[0]?.id).toEqual(expect.any(String));
    expect(claude.seen).toContain('log_meal');

    const stored = await Effect.runPromise(db.query.meal.findMany({ where: { userId } }));
    expect(stored).toHaveLength(1);
  });

  it('announces the meal it logged', async () => {
    const person = await freshUser('announce');
    const { ask } = person;
    await logCafe(person);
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

    const turn = read((await ask('note-moi deux carreaux de chocolat').expect(200)).text);

    expect(turn.done?.meals[0]?.title).toBe('Carreau de chocolat');
    expect(turn.done?.meals[0]?.totalKcal).toBe(110);
  });

  it('corrects the last meal when asked to change it', async () => {
    const person = await freshUser('correct');
    const { ask } = person;
    await logCafe(person);
    claude.next = cafeAuLait;
    claude.toolCalls = [{ name: 'fix_meal', input: { correction: 'sans le chocolat finalement' } }];
    claude.reply = 'Corrigé.';

    const turn = read((await ask('enlève le chocolat de mon café').expect(200)).text);

    expect(claude.seen).toContain('fix_meal');
    expect(turn.done?.meals[0]?.title).toBe('Café au lait');
  });

  it('reads further back when the question needs it', async () => {
    const { ask } = await freshUser('further');
    claude.toolCalls = [{ name: 'read_days', input: { days: 30 } }];
    claude.reply = 'Sur trente jours tu es plutôt régulier.';

    const turn = read((await ask('et sur le mois dernier ?').expect(200)).text);
    expect(turn.done?.text).toContain('trente jours');
    expect(claude.seen).toContain('read_days');
  });

  it('sees the scale month by month, and week by week when it asks', async () => {
    const { userId, ask } = await freshUser('scale');
    await Effect.runPromise(
      db.insert(tables.weightEntry).values([
        { userId, measuredAt: new Date(Date.now() - 400 * 86_400_000), kg: 82 },
        { userId, measuredAt: new Date(Date.now() - 20 * 86_400_000), kg: 75 },
        { userId, measuredAt: new Date(Date.now() - 19 * 86_400_000), kg: 76 },
      ]),
    );
    claude.toolCalls = [{ name: 'read_weights', input: { weeks: 8 } }];
    claude.results = [];

    await ask("j'en suis où depuis l'an dernier ?").expect(200);

    const yearAgo = new Date(Date.now() - 400 * 86_400_000).toISOString().slice(0, 7);
    expect(claude.lastPrompt).toContain('Son poids, moyenne par mois:');
    expect(claude.lastPrompt).toContain(`- ${yearAgo}: 82 kg`);
    expect(claude.results[0]).toContain('semaine du');
    expect(claude.results[0]).not.toContain('82 kg');
  });

  it('says something rather than nothing when the turn comes back empty', async () => {
    const { ask } = await freshUser('empty-turn');
    // The SDK caps the rounds itself; a turn that ran out of them answers with
    // no text, and the person must not be handed a blank bubble.
    claude.toolCalls = [];
    claude.reply = '';

    const turn = read((await ask('boucle infinie ?').expect(200)).text);
    expect(turn.deltas).toHaveLength(0);
    expect(turn.done?.text).toContain('reformule');
  });

  describe('acting on the journal', () => {
    it('notes a meal on the day she says, and confirms it when the turn says nothing', async () => {
      const { ask: theirAsk } = await freshUser('journal-day');
      claude.next = cafeAuLait;
      claude.toolCalls = [
        { name: 'log_meal', input: { description: 'un café au lait hier matin', daysAgo: 1, time: '08:30' } },
      ];
      claude.reply = '';

      const turn = read((await theirAsk("note-moi le café au lait d'hier matin").expect(200)).text);

      expect(turn.done?.text).toContain('Café au lait noté');
      const meal = await Effect.runPromise(
        Effect.map(db.query.meal.findFirst({ where: { id: turn.done!.meals[0].id } }), requireRow),
      );
      expect(dayKey(meal.eatenAt, 'Europe/Paris')).toBe(dayKey(new Date(Date.now() - 86_400_000), 'Europe/Paris'));
    });

    it('keeps every meal of a turn, and shows today with ids and the long view', async () => {
      const { ask: theirAsk } = await freshUser('journal-turn');
      claude.next = cafeAuLait;
      claude.toolCalls = [
        { name: 'log_meal', input: { description: 'un café au lait' } },
        { name: 'log_meal', input: { description: 'un grand café au lait' } },
      ];
      claude.reply = 'Les deux sont notés.';

      const turn = read((await theirAsk('note-moi deux cafés au lait').expect(200)).text);
      expect(turn.done?.meals).toHaveLength(2);

      claude.toolCalls = [];
      claude.reply = 'Ça avance.';
      await theirAsk('je suis sur la bonne voie ?').expect(200);
      expect(claude.lastPrompt).toContain(`(id ${turn.done!.meals[0].id})`);
      expect(claude.lastPrompt).toContain("Vue d'ensemble:");
      expect(claude.lastPrompt).toContain('Régularité:');
      // What the earlier turn did travels with its words.
      expect(claude.lastPrompt).toContain('[noté: Café au lait, 90 kcal');
    });

    it('answers rather than fails when the free analyses of the day are spent', async () => {
      const person = await freshUser('journal-spent');
      const { userId: theirId, ask: theirAsk } = person;
      await logCafe(person);
      // The free analyses of the day are spent: putting the café right needs one more.
      const today = new Date();
      today.setUTCHours(0, 0, 0, 0);
      await Effect.runPromise(
        db.update(tables.user).set({ quotaDate: today, quotaUsed: 3 }).where(eq(tables.user.id, theirId)),
      );
      claude.toolCalls = [{ name: 'fix_meal', input: { correction: 'sans sucre' } }];
      claude.results = [];
      claude.reply = "Je n'ai pas pu le corriger aujourd'hui.";

      const turn = read((await theirAsk('enlève le sucre').expect(200)).text);
      expect(turn.done?.meals).toEqual([]);
      expect(claude.results[0]).toContain("Plus d'analyse gratuite");
    });

    it('puts right the meal it is pointed at rather than the last one', async () => {
      const person = await freshUser('journal-pointed');
      const { userId: theirId, ask: theirAsk } = person;
      // Yesterday's café, then today's: the one pointed at is not the last.
      await logCafe(person, { description: 'un café au lait hier matin', daysAgo: 1, time: '08:30' });
      await logCafe(person);
      const [first] = await Effect.runPromise(
        db.query.meal.findMany({ where: { userId: theirId }, orderBy: { eatenAt: 'asc' }, columns: { id: true } }),
      );
      claude.next = cafeAuLait;
      claude.toolCalls = [{ name: 'fix_meal', input: { correction: 'avec du lait demi-écrémé', mealId: first.id } }];
      claude.reply = 'Corrigé.';

      const turn = read((await theirAsk("le café d'hier, c'était du demi-écrémé").expect(200)).text);
      expect(turn.done?.meals[0]).toMatchObject({ id: first.id, action: 'fixed' });
    });

    it('portions out a plate, then notes it once from the thread', async () => {
      const { auth, ask: theirAsk } = await freshUser('journal-plate');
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

      const turn = read((await theirAsk('les bonnes quantités pour ce soir ?').expect(200)).text);
      // The phone hears which tool is at work before the answer arrives.
      expect(turn.statuses).toEqual(['show_plate']);
      expect(turn.done?.plate).toMatchObject({ title: 'Ton dîner', totalKcal: 520 });
      const messageId = turn.done!.messageId;

      claude.next = cafeAuLait;
      const noted = await request(app.url).post(`/coach/messages/${messageId}/plate`).set(theirs).expect(201);
      expect(noted.body.meal).toMatchObject({ action: 'logged', title: 'Café au lait' });
      // A second tap does not note it twice.
      const again = await request(app.url).post(`/coach/messages/${messageId}/plate`).set(theirs).expect(201);
      expect(again.body.meal.id).toBe(noted.body.meal.id);

      const thread = await request(app.url).get('/coach/messages').set(theirs).expect(200);
      const answer = thread.body.messages.find((message: { id: string }) => message.id === messageId);
      expect(answer.plate.mealId).toBe(noted.body.meal.id);
      expect(answer.meals).toHaveLength(1);
    });

    it('takes a meal out, and the thread remembers the addition as undone', async () => {
      const person = await freshUser('journal-remove');
      const { auth, userId: theirId, ask: theirAsk } = person;
      const theirs = auth();
      await logCafe(person);
      const latest = await Effect.runPromise(
        Effect.map(
          db.query.meal.findFirst({ where: { userId: theirId }, orderBy: { eatenAt: 'desc' }, columns: { id: true } }),
          requireRow,
        ),
      );
      claude.toolCalls = [{ name: 'remove_meal', input: {} }];
      claude.reply = 'Retiré.';

      const turn = read((await theirAsk("enlève le dernier, je ne l'ai pas bu").expect(200)).text);
      expect(turn.done?.meals[0]).toMatchObject({ id: latest.id, action: 'removed' });
      expect(
        await Effect.runPromise(
          Effect.map(db.query.meal.findFirst({ where: { id: latest.id } }), (row) => row ?? null),
        ),
      ).toBeNull();

      const thread = await request(app.url).get('/coach/messages').set(theirs).expect(200);
      const added = thread.body.messages
        .flatMap((message: { meals: { id: string; action: string; undone?: boolean }[] }) => message.meals)
        .find((meal: { id: string; action: string }) => meal.id === latest.id && meal.action === 'logged');
      expect(added.undone).toBe(true);
    });
  });

  it("fixes the week's lever, shows it on the thread and tallies it in the prompt", async () => {
    const { auth, ask } = await freshUser('lever');
    claude.toolCalls = [
      { name: 'set_lever', input: { title: '90 g de protéines par jour', kind: 'protein', target: 90 } },
    ];
    claude.reply = 'Va pour 90 g de protéines par jour cette semaine.';

    const turn = read((await ask('ok, je tente les protéines').expect(200)).text);
    expect(turn.done?.lever).toMatchObject({ title: '90 g de protéines par jour', kind: 'protein', target: 90 });

    const thread = await request(app.url).get('/coach/messages').set(auth()).expect(200);
    expect(thread.body.lever.weekOf).toBe(turn.done!.lever!.weekOf);

    claude.toolCalls = [];
    claude.reply = 'Tu tiens bon.';
    await ask('je tiens mon levier ?').expect(200);
    expect(claude.lastPrompt).toContain('Défi de cette semaine: 90 g de protéines par jour');
  });

  it('keeps a thread in the order it was said, even within one millisecond', async () => {
    const fresh = await signInAs(app.url, 'test-coach-same-instant');
    const at = new Date('2026-11-05T12:00:00.000Z');
    const said = Array.from({ length: 40 }, (_, index) => ({
      userId: fresh.body.userId as string,
      role: index % 2 === 0 ? 'user' : 'assistant',
      content: `message ${index}`,
      createdAt: at,
    }));
    // One at a time, as a thread is written, so the rows hold their true order.
    for (const message of said) {
      await Effect.runPromise(db.insert(tables.coachMessage).values(message));
    }

    const response = await request(app.url)
      .get('/coach/messages')
      .set({ Authorization: `Bearer ${fresh.body.accessToken}` })
      .expect(200);

    expect(response.body.messages.map((message: { content: string }) => message.content)).toEqual(
      said.map(({ content }) => content),
    );
  });

  it('refuses once the weekly quota is spent', async () => {
    const { userId, ask } = await freshUser('weekly-quota');
    await Effect.runPromise(
      db
        .update(tables.user)
        .set({ coachUsed: 10, coachWeek: startOfWeek(new Date()) })
        .where(eq(tables.user.id, userId)),
    );

    const response = await ask('encore une question').expect(403);
    expect(response.body.code).toBe('quota_exhausted');
  });

  it('rejects an empty question', async () => {
    const { auth } = await freshUser('empty-question');
    await request(app.url).post('/coach/messages').set(auth()).send({ text: '' }).expect(400);
  });
});

function startOfWeek(date: Date): Date {
  const day = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  const weekday = (day.getUTCDay() + 6) % 7;
  return new Date(day.getTime() - weekday * 86_400_000);
}
