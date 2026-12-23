/**
 * Captures what the adapters of commit `56d77f2` send the provider, byte for
 * byte, before they are removed.
 *
 *   bun packages/gloups-ai/scripts/capture-golden.ts
 *
 * The commit is checked out and installed in a temporary folder. Each case of
 * `test/golden/cases.ts` goes through its own adapter there, which talks to a
 * provider made of the case's answers, on the loopback address. No key, no
 * database, no model.
 */
import { BunRuntime, BunServices } from '@effect/platform-bun';
import { Array as Arr, Console, DateTime, Effect, FileSystem, Path, Result, Schema } from 'effect';
import { ChildProcess, ChildProcessSpawner } from 'effect/process';

import { cases, NOW, SEED } from '../test/golden/cases.ts';
import {
  type ActionResult,
  type GoldenAnswer,
  type GoldenCase,
  type Language,
  languagesOf,
  Requests,
  requestsFolder,
  type WeighIn,
} from '../test/golden/golden.ts';

const COMMIT = '56d77f2';
const HAIKU = 'claude-haiku-5-5';
const SONNET = 'claude-sonnet-5-5';
const PERSON = 'sam';

class CaptureFailed extends Schema.TaggedError<CaptureFailed, { readonly brand: unique symbol }>()(
  'CaptureFailed',
  { message: Schema.String },
) {}

const encodeJson = Schema.encodeResult(Schema.fromJsonString(Schema.Unknown));
const json = (value: unknown): string => Result.getOrThrow(encodeJson(value));

/** One frame of the provider's stream. */
const frame = (type: string, data: object): string => `event: ${type}\ndata: ${json({ type, ...data })}\n\n`;

const block = (index: number, content: object, delta: object): string =>
  frame('content_block_start', { index, content_block: content }) +
  frame('content_block_delta', { index, delta }) +
  frame('content_block_stop', { index });

const words = (index: number, text: string): string =>
  block(index, { type: 'text', text: '' }, { type: 'text_delta', text });

/** An answer as the provider writes it. */
const written = (answer: GoldenAnswer): string => {
  const opening = frame('message_start', {
    message: {
      id: 'msg_golden',
      type: 'message',
      role: 'assistant',
      model: 'golden',
      content: [],
      stop_reason: null,
      stop_sequence: null,
      usage: { input_tokens: 10, output_tokens: 1 },
    },
  });
  const closing = (reason: string) =>
    frame('message_delta', { delta: { stop_reason: reason, stop_sequence: null }, usage: { output_tokens: 5 } }) +
    frame('message_stop', {});
  if ('text' in answer) return opening + words(0, answer.text) + closing('end_turn');
  const { id, name, input } = answer.tool;
  const before = answer.before === undefined ? '' : words(0, answer.before);
  const call = block(
    answer.before === undefined ? 0 : 1,
    { type: 'tool_use', id, name, input: {} },
    { type: 'input_json_delta', partial_json: json(input) },
  );
  return opening + before + call + closing('tool_use');
};

/** A provider that says each answer of the case once, and refuses to say more. */
const provider = (answers: readonly GoldenAnswer[]) =>
  Effect.acquireRelease(
    Effect.sync(() => {
      const bodies: string[] = [];
      const server = Bun.serve({
        hostname: '127.0.0.1',
        port: 0,
        fetch: (request) =>
          request.text().then((body) => {
            bodies.push(body);
            const answer = answers[bodies.length - 1];
            return answer === undefined
              ? new Response(null, { status: 500 })
              : new Response(written(answer), { headers: { 'content-type': 'text/event-stream' } });
          }),
      });
      /** What the journal says to the tool the model just called. */
      const result = (): ActionResult | undefined => {
        const answer = answers[bodies.length - 1];
        return answer !== undefined && 'tool' in answer ? answer.result : undefined;
      };
      return { bodies, result, server, url: `http://127.0.0.1:${server.port}` };
    }),
    ({ server }) => Effect.promise(() => server.stop(true)),
  );

type Provider = Effect.Success<ReturnType<typeof provider>>;

/**
 * That commit's code runs on the Effect it was installed with: two copies of
 * the library must not meet in one program. All its services count as one
 * requirement, `World`, which `worldOf` provides whole.
 */
interface World {
  readonly _: unique symbol;
}
type OldEffect = typeof import('effect');
type Key<Service> = import('effect').Context.Key<World, Service>;
type WorldLayer = import('effect').Layer.Layer<World, Error, World>;
type Program = Effect.Effect<unknown, Error, World>;
type Hear = () => Effect.Effect<void>;
type Refuse = { readonly make: (fields: object) => Error };
type Write = { readonly write: (brief: object, hear: Hear) => Program };

/** The adapters of the checkout, by the names they have there. */
const loadToday = Effect.fn('loadToday')(function* (checkout: string) {
  const path = yield* Path.Path;
  const load = <Module extends object>(file: string) =>
    Effect.promise((): Promise<Module> => import(path.join(checkout, file)));
  const take = Effect.fnUntraced(function* <Export>(file: string, name: string) {
    const found = (yield* load<Record<string, Export>>(`packages/gloups-server/src/${file}.ts`))[name];
    return found ?? (yield* CaptureFailed.make({ message: `${file} has no ${name}` }));
  });

  return {
    effect: yield* load<OldEffect>('node_modules/effect/dist/index.js'),
    contracts: yield* load<{
      readonly parse: (schema: unknown, input: unknown) => object;
      readonly batchAnswerSchema: unknown;
      readonly dayPointSchema: unknown;
      readonly daySummarySchema: unknown;
      readonly estimationSchema: unknown;
      readonly kitchenSchema: unknown;
      readonly leverSchema: unknown;
      readonly progressSchema: unknown;
    }>('packages/gloups-contracts/dist/index.js'),

    makeClaudeAgent: yield* take<(config: object) => object>('ai/claude-agent', 'makeClaudeAgent'),
    personalContext: yield* take<(db: object, person: string, text?: string) => Program>(
      'logging/infrastructure/analysis/context',
      'personalContext',
    ),
    toEstimation: yield* take<(meal: object) => object>('logging/domain/meal', 'toEstimation'),

    AiUnavailable: yield* take<Refuse>('shared/domain/refusals', 'AiUnavailable'),
    MealNotFound: yield* take<Refuse>('logging/domain/errors', 'MealNotFound'),
    MealUpstream: yield* take<Refuse>('logging/domain/errors', 'MealUpstream'),
    NotFood: yield* take<Refuse>('logging/domain/errors', 'NotFood'),
    QuotaExhausted: yield* take<Refuse>('shared/domain/refusals', 'QuotaExhausted'),

    Agent: yield* take<Key<object>>('ai/agent', 'Agent'),
    Analysis: yield* take<Key<object>>('logging/application/analysis', 'Analysis'),
    CoachThreads: yield* take<Key<object>>('coaching/application/coach-ports', 'CoachThreads'),
    Database: yield* take<Key<object>>('db/database', 'Database'),
    Days: yield* take<Key<object>>('logging/application/days', 'Days'),
    Meals: yield* take<Key<object>>('logging/application/meals', 'Meals'),
    ProgressReports: yield* take<Key<object>>('progress/application/progress-reports', 'ProgressReports'),

    EstimationWriter: yield* take<
      Key<{
        readonly text: (request: object, context: unknown) => Program;
        readonly photo: (request: object, context: unknown, hear: Hear) => Program;
      }>
    >('logging/application/estimations', 'EstimationWriter'),
    MealEstimator: yield* take<
      Key<{
        readonly foods: (person: string, text: string, eatenAt: Date, language: Language) => Program;
        readonly correction: (
          meal: object,
          text: string,
          person: string,
          image: object | undefined,
          language: Language,
        ) => Program;
      }>
    >('logging/application/meal-neighbours', 'MealEstimator'),
    CoachMind: yield* take<
      Key<{ readonly converse: (person: string, question: string, language: Language, hear: Hear) => Program }>
    >('coaching/application/coach-ports', 'CoachMind'),
    TipWriter: yield* take<Key<{ readonly write: (brief: object) => Program }>>(
      'coaching/application/tip-ports',
      'TipWriter',
    ),
    IdeaWriter: yield* take<Key<Write>>('planning/application/idea-writer', 'IdeaWriter'),
    WeekWriter: yield* take<Key<Write>>('planning/application/week-writer', 'WeekWriter'),
    BatchWriter: yield* take<Key<Write>>('planning/application/batch-writer', 'BatchWriter'),
    MacroWriter: yield* take<Key<{ readonly complete: (product: object, missing: readonly string[]) => Program }>>(
      'catalog/application/macro-writer',
      'MacroWriter',
    ),

    adapters: [
      yield* take<WorldLayer>('logging/infrastructure/analysis/estimation-adapters', 'estimationWriterLayer'),
      yield* take<WorldLayer>('logging/infrastructure/agent-meal-estimator', 'mealEstimatorLayer'),
      yield* take<WorldLayer>('coaching/infrastructure/agent-coach-mind', 'coachMindLayer'),
      yield* take<WorldLayer>('coaching/infrastructure/tip-adapters', 'tipWriterLayer'),
      yield* take<WorldLayer>('planning/infrastructure/agent-idea-writer', 'ideaWriterLayer'),
      yield* take<WorldLayer>('planning/infrastructure/agent-week-writer', 'weekWriterLayer'),
      yield* take<WorldLayer>('planning/infrastructure/agent-batch-writer', 'batchWriterLayer'),
      yield* take<WorldLayer>('catalog/infrastructure/agent-macro-writer', 'macroWriterLayer'),
    ] as const,
  };
});
type Today = Effect.Success<ReturnType<typeof loadToday>>;

const dateOf = (at: number): Date => DateTime.toDate(DateTime.makeUnsafe(at));
const weighed = (weighIns: readonly WeighIn[]) =>
  Arr.map(weighIns, ({ kg, measuredAt }) => ({ kg, measuredAt: dateOf(measuredAt) }));

/** Who the case is about, as their account and journal rows say it. */
const personOf = (golden: GoldenCase) => {
  switch (golden.call) {
    case 'coach': {
      const { expecting, goal, kitchen, record, skippedMoments, thread, weighIns } = golden.input;
      return { profile: { expecting, goal, skippedMoments, timeZone: record.timeZone }, kitchen, record, thread, weighIns };
    }
    case 'text':
    case 'foods':
    case 'photo':
      return { profile: { timeZone: golden.input.record.timeZone }, record: golden.input.record };
    case 'correction':
      return { profile: { timeZone: golden.input.timeZone } };
    default:
      return {};
  }
};

/** The rest of the server as the adapters see it: the case's own rows, and its answers to the coach's tools. */
const worldOf = (today: Today, golden: GoldenCase, { result, url }: Provider) => {
  const { Effect: E, Layer } = today.effect;
  const { parse } = today.contracts;
  const { kitchen, profile, record, thread = [], weighIns = [] } = personOf(golden);

  const touched = () => {
    const answered = result();
    return answered !== undefined && 'meal' in answered ? answered.meal : undefined;
  };
  const refusals = {
    failed: () => today.MealUpstream.make({ cause: today.AiUnavailable.make({ code: 'ai_overloaded' }) }),
    meal_not_found: () => today.MealNotFound.make({}),
    no_food: () => today.NotFood.make({}),
    quota_exhausted: () => today.MealUpstream.make({ cause: today.QuotaExhausted.make({ resetsAt: dateOf(NOW) }) }),
  };
  const act = E.suspend(() => {
    const answered = result();
    if (answered !== undefined && 'refused' in answered) return E.fail(refusals[answered.refused]());
    return E.succeed({ meal: touched() });
  });

  const rows = (list: readonly unknown[] = []) => ({ findMany: () => E.succeed(list) });
  const db = {
    query: {
      profile: { findFirst: () => E.succeed(profile) },
      correction: rows(Arr.map(record?.corrections ?? [], (text) => ({ text }))),
      meal: { ...rows(record?.meals), findFirst: () => E.sync(touched) },
      portionFix: rows(record?.fixes),
      coachMessage: rows(thread),
      weightEntry: {
        findMany: () =>
          E.sync(() => {
            const answered = result();
            return weighed(answered !== undefined && 'weighIns' in answered ? answered.weighIns : weighIns);
          }),
      },
    },
    select: () => ({ from: () => ({ where: () => E.succeed([kitchen]) }) }),
    insert: () => ({ values: () => ({ onConflictDoUpdate: () => E.void }) }),
  };

  const journal =
    golden.call === 'coach'
      ? {
          day: parse(today.contracts.daySummarySchema, golden.input.day),
          lever: golden.input.lever === null ? null : parse(today.contracts.leverSchema, golden.input.lever),
          progress: parse(today.contracts.progressSchema, golden.input.progress),
        }
      : undefined;

  const services = Layer.mergeAll(
    Layer.succeed(
      today.Agent,
      today.makeClaudeAgent({
        apiKey: today.effect.Redacted.make('synthetic-key'),
        apiUrl: url,
        concurrency: 1,
        model: HAIKU,
        photoModel: SONNET,
      }),
    ),
    Layer.succeed(today.Analysis, { analyseText: () => act }),
    Layer.succeed(today.CoachThreads, { lever: () => E.succeed(journal?.lever) }),
    Layer.succeed(today.Database, db),
    Layer.succeed(today.Days, { getDay: () => E.succeed(journal?.day) }),
    Layer.succeed(today.Meals, { correct: () => act, remove: () => E.void }),
    Layer.succeed(today.ProgressReports, {
      days: () =>
        E.sync(() => {
          const answered = result();
          return answered !== undefined && 'days' in answered
            ? Arr.map(answered.days, (day) => parse(today.contracts.dayPointSchema, day))
            : [];
        }),
      get: () => E.succeed(journal?.progress),
    }),
  );
  return { db, layer: Layer.mergeAll(...today.adapters).pipe(Layer.provideMerge(services)) };
};

/** The case, put to its adapter as the server puts it. */
const callOf = (today: Today, golden: GoldenCase, language: Language, db: object): Program => {
  const { Effect: E } = today.effect;
  const { batchAnswerSchema, estimationSchema, daySummarySchema, kitchenSchema, parse } = today.contracts;
  const hear: Hear = () => E.void;
  const caller = { language, userId: PERSON };

  switch (golden.call) {
    case 'text': {
      const { text } = golden.input;
      const request = { ...caller, text, eatenAt: dateOf(golden.input.eatenAt), source: 'text' };
      return E.gen(function* () {
        const writer = yield* today.EstimationWriter;
        const context = yield* today.personalContext(db, PERSON, text);
        return yield* writer.text(request, context);
      });
    }
    case 'photo': {
      const { depth, image, mediaType, note } = golden.input;
      const request = {
        ...caller,
        depth,
        eatenAt: dateOf(golden.input.eatenAt),
        image: Buffer.from(image, 'base64'),
        mediaType,
        note,
      };
      return E.gen(function* () {
        const writer = yield* today.EstimationWriter;
        const context = yield* today.personalContext(db, PERSON);
        return yield* writer.photo(request, context, hear);
      });
    }
    case 'foods': {
      const { eatenAt, text } = golden.input;
      return E.flatMap(today.MealEstimator, (meals) => meals.foods(PERSON, text, dateOf(eatenAt), language));
    }
    case 'correction': {
      const { correction, eatenAt, image, previous } = golden.input;
      const meal = {
        eatenAt: dateOf(eatenAt),
        items: Arr.map(previous.items, (item, position) => ({ ...item, position })),
        mealType: previous.mealType,
        title: previous.title,
      };
      // The adapter reads the stored meal; the case names what the model must be shown.
      if (json(today.toEstimation(meal)) !== json(parse(estimationSchema, previous))) {
        return E.fail(CaptureFailed.make({ message: 'The stored meal does not read back as the previous estimation' }));
      }
      const photo = image === undefined ? undefined : { base64: image, mediaType: 'image/jpeg' };
      return E.flatMap(today.MealEstimator, (meals) => meals.correction(meal, correction, PERSON, photo, language));
    }
    case 'coach':
      return E.flatMap(today.CoachMind, (coach) => coach.converse(PERSON, golden.input.question, language, hear));
    case 'tips': {
      const { lines, meal } = golden.input;
      const brief = {
        ...caller,
        day: parse(daySummarySchema, golden.input.day),
        lines,
        meal: { ...meal, eatenAt: dateOf(meal.eatenAt) },
      };
      return E.flatMap(today.TipWriter, (tips) => tips.write(brief));
    }
    case 'ideas': {
      const brief = { ...caller, ...golden.input, kitchen: parse(kitchenSchema, golden.input.kitchen) };
      return E.flatMap(today.IdeaWriter, (ideas) => ideas.write(brief, hear));
    }
    case 'week': {
      const brief = { ...caller, ...golden.input, kitchen: parse(kitchenSchema, golden.input.kitchen) };
      return E.flatMap(today.WeekWriter, (week) => week.write(brief, hear));
    }
    case 'batch': {
      const { swap } = golden.input;
      const brief = {
        ...caller,
        ...golden.input,
        kitchen: parse(kitchenSchema, golden.input.kitchen),
        swap: swap === undefined ? undefined : { index: swap.index, plan: parse(batchAnswerSchema, swap.plan) },
      };
      return E.flatMap(today.BatchWriter, (batch) => batch.write(brief, hear));
    }
    case 'macros':
      return E.flatMap(today.MacroWriter, (macros) => macros.complete(golden.input.product, golden.input.missing));
  }
};

/** Runs a case on the checkout's own Effect, so this is a runtime of its own. */
const runToday = (today: Today, golden: GoldenCase, language: Language, heard: Provider): Promise<unknown> => {
  const { Clock, Effect: E, ManagedRuntime, Random } = today.effect;
  const { db, layer } = worldOf(today, golden, heard);
  const runtime = ManagedRuntime.make(layer);
  const program = E.gen(function* () {
    const clock = yield* Clock.Clock;
    // Still at the same instant, and still able to wait.
    const stopped: typeof clock = Object.assign(Object.create(clock), {
      currentTimeMillis: E.succeed(NOW),
      currentTimeMillisUnsafe: () => NOW,
    });
    return yield* callOf(today, golden, language, db).pipe(
      Random.withSeed(SEED),
      E.provideService(Clock.Clock, stopped),
    );
  });
  return runtime.runPromise(program).finally(() => runtime.dispose());
};

/** The bodies one case sends, in order. */
const capture = Effect.fn('capture')(function* (today: Today, golden: GoldenCase, language: Language) {
  const heard = yield* provider(golden.answers);
  yield* Effect.tryPromise({
    try: () => runToday(today, golden, language, heard),
    catch: (cause) => CaptureFailed.make({ message: `${golden.name}, ${language}: ${String(cause)}` }),
  });
  // Fewer means a tool was not called; more, that an answer was refused.
  if (heard.bodies.length !== golden.answers.length) {
    return yield* CaptureFailed.make({
      message: `${golden.name}, ${language}: ${heard.bodies.length} requests for ${golden.answers.length} answers`,
    });
  }
  return heard.bodies;
}, Effect.scoped);

/** The commit, installed and ready to import, gone when the scope closes. */
const checkout = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
  const repository = yield* path.fromFileUrl(new URL('../../..', import.meta.url));
  const folder = yield* fs.makeTempDirectoryScoped({ prefix: 'gloups-golden-' });
  const run = Effect.fnUntraced(function* (command: string, ...args: string[]) {
    const code = yield* spawner.exitCode(
      ChildProcess.make(command, args, { cwd: folder, stderr: 'inherit', stdout: 'inherit' }),
    );
    if (code !== 0) return yield* CaptureFailed.make({ message: `${command} ${args[0]} ended with ${code}` });
  });
  yield* run('git', 'clone', '--quiet', '--no-checkout', repository, '.');
  yield* run('git', 'checkout', '--quiet', COMMIT);
  yield* run('bun', 'install', '--frozen-lockfile', '--ignore-scripts');
  yield* run('bun', 'run', '--filter', '@gloups/contracts', 'build');
  return folder;
});

const main = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem;
  const folder = yield* checkout;
  const today = yield* loadToday(folder);
  // Collected before anything is written, so a failure leaves the files as they were.
  const captured = yield* Effect.forEach(
    Arr.flatMap(cases, (golden) => Arr.map(languagesOf(golden), (language) => ({ golden, language }))),
    ({ golden, language }) =>
      capture(today, golden, language).pipe(
        Effect.flatMap(Schema.encodeEffect(Requests)),
        Effect.map((file) => ({ file, id: `${golden.name}.${language}` })),
      ),
    { concurrency: 1 },
  );
  yield* fs.remove(requestsFolder, { force: true, recursive: true });
  yield* fs.makeDirectory(requestsFolder);
  yield* Effect.forEach(captured, ({ file, id }) => fs.writeFileString(`${requestsFolder}${id}.json`, `${file}\n`), {
    concurrency: 1,
    discard: true,
  });
  yield* Console.log(`${captured.length} files in ${requestsFolder}`);
});

main.pipe(Effect.scoped, Effect.provide(BunServices.layer), BunRuntime.runMain);
