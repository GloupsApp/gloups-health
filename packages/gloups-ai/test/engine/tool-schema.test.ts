import { describe, expect, it } from 'bun:test';
import { integerBetween, list, text } from '@gloups/domain/Ai/limits';
import { Array as Arr, Effect, Option, Schema } from 'effect';

import { defineTool, type ModelTool } from '../../src/engine/tool-schema.ts';
import { goldenRequests } from '../golden/golden.ts';
import { json } from '../provider-stub.ts';

const written = (tool: ModelTool) => json(tool.parameters);

/** The schema a golden request gives one of its tools. */
const goldenTool = Effect.fnUntraced(function* (id: 'coach-bare.fr' | 'text-bare.fr', name: string) {
  const [request = ''] = yield* goldenRequests(id);
  const Tools = Schema.Struct({ tools: Schema.Array(Schema.Struct({ name: Schema.String, input_schema: Schema.Unknown })) });
  const { tools } = yield* Schema.decodeEffect(Schema.fromJsonString(Tools))(request);
  return json(Arr.findFirst(tools, (tool) => tool.name === name).pipe(Option.map((tool) => tool.input_schema), Option.getOrNull));
});

const lookUp = defineTool({
  name: 'ciqual',
  description: 'Cherche des aliments.',
  input: Schema.Struct({ names: list(text(1, 60), { min: 1, max: 20 }) }),
  run: ({ names }, callId) =>
    names.includes('inconnu') ? Effect.fail({ message: 'table fermée' }) : Effect.succeed(`${callId}: ${Arr.join(names, ', ')}`),
});

describe('defineTool', () => {
  it('writes the schema of a tool as today, byte for byte', () =>
    Effect.gen(function* () {
      const today = yield* goldenTool('text-bare.fr', 'ciqual');
      expect(written(lookUp)).toBe(today);
    }).pipe(Effect.runPromise));

  it('writes what a field may hold, what it is for and which can be left out', () =>
    Effect.gen(function* () {
      const logMeal = defineTool({
        name: 'log_meal',
        description: '',
        input: Schema.Struct({
          description: Schema.String.annotate({ description: "Le repas tel qu'elle le décrit." }),
          daysAgo: Schema.optionalKey(
            integerBetween(0, 6).annotate({
              description: "0 pour aujourd'hui, 1 pour hier. À omettre si elle ne dit rien du jour.",
            }),
          ),
          time: Schema.optionalKey(
            Schema.String.check(Schema.isPattern(/^([01]\d|2[0-3]):[0-5]\d$/u)).annotate({
              description: "L'heure chez elle, HH:mm, quand elle la donne ou qu'elle dit 'ce matin', 'à midi', 'hier soir'.",
            }),
          ),
        }),
        run: () => Effect.succeed(''),
      });
      const today = yield* goldenTool('coach-bare.fr', 'log_meal');
      expect(written(logMeal)).toBe(today);
    }).pipe(Effect.runPromise));

  it('runs with its input read, and the name of the call', () =>
    Effect.gen(function* () {
      const result = yield* lookUp.run({ names: ['riz'] }, 'toolu_1');
      expect(result).toBe('toolu_1: riz');
    }).pipe(Effect.runPromise));

  it('tells the model what went wrong, in its input or on the way', () =>
    Effect.gen(function* () {
      const unread = yield* lookUp.run({ names: [] }, 'toolu_1');
      const failed = yield* lookUp.run({ names: ['inconnu'] }, 'toolu_1');
      expect(unread).toStartWith('Erreur: ');
      expect(failed).toBe('Erreur: table fermée');
    }).pipe(Effect.runPromise));
});
