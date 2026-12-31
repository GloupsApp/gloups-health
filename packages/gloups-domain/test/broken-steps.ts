import type * as Aggregate from '@alchemy.run/domain/Aggregate';
import type * as Decision from '@alchemy.run/domain/Decision';
import { expect } from '@effect/vitest';
import * as Arr from 'effect/Array';
import * as Effect from 'effect/Effect';
import * as Rec from 'effect/Record';
import * as Schema from 'effect/Schema';

/** The states a decision reads, by the names it reads them by. */
type States = Readonly<Record<string, unknown>>;

interface Step<Command> {
  readonly before: States;
  readonly after: States;
  readonly command: Command;
  readonly events: readonly { readonly _tag: string }[];
}

/** One state, or several for what a decision reads a list of. */
const each = (states: unknown): readonly unknown[] => Arr.ensure(states);

/** The names of the rules this does not keep. An aggregate among others has lost the type of what its rules take. */
const unkept = (rules: Readonly<Record<string, (given: never) => unknown>> | undefined, given: unknown) =>
  Rec.keys(Rec.filter(rules ?? {}, (holds) => (holds as (given: unknown) => unknown)(given) !== true));

/** Each rule a state of the aggregate breaks, by name, its schema first. */
export const brokenBy = ({
  of: { aggregateName, definition },
  state,
}: {
  readonly of: Aggregate.Any;
  readonly state: unknown;
}) => [
  ...(Schema.is(definition.state)(state) ? [] : [`${aggregateName} stays in its schema`]),
  ...unkept(definition.invariants, state),
];

const allBroken = ({ reads }: Decision.Any, states: States) =>
  Arr.flatMap(Rec.toEntries(reads), ([name, aggregate]) =>
    Arr.flatMap(each(states[name]), (state) => brokenBy({ of: aggregate, state })),
  );

/** The same for what one step must keep: the rules of what it was recorded on, then the decision's own. */
const brokenStep = <Command>({ definition, reads }: Decision.Any, step: Step<Command>) => [
  ...Arr.flatMap(Rec.toEntries(reads), ([name, aggregate]) => {
    const events = Arr.filter(step.events, ({ _tag }) =>
      Arr.some(aggregate.definition.events, ({ tag }) => tag === _tag),
    );
    const { command } = step;
    return Arr.flatMap(Arr.zip(each(step.before[name]), each(step.after[name])), ([before, after]) =>
      unkept(aggregate.definition.transitions, { before, after, command, events }),
    );
  }),
  ...unkept(definition.transitions, step),
];

/**
 * Sends a command to a decision the prover cannot follow, and checks of what it
 * leaves all that would have been proved: every rule of what it reads, and its
 * own. As a proof does, it starts from states the rules allow.
 */
export const keepsTheRules = Effect.fn('keepsTheRules')(function* <
  Command,
  Read extends States,
  E,
  R,
  SendR,
>(
  decision: Decision.Any,
  input: {
    readonly command: Command;
    /** The states it reads, as they are now. */
    readonly look: Effect.Effect<Read, never, R>;
    readonly send: (command: Command) => Effect.Effect<
      { readonly events: readonly { readonly _tag: string }[] },
      E,
      SendR
    >;
  },
) {
  const { command, look, send } = input;
  const before = yield* look;
  expect(allBroken(decision, before)).toEqual([]);
  // A refusal records nothing.
  const { events } = yield* send(command).pipe(Effect.orElseSucceed(() => ({ events: [] })));
  const after = yield* look;
  if (events.length === 0) expect(after).toEqual(before);
  expect(allBroken(decision, after)).toEqual([]);
  expect(brokenStep(decision, { before, after, command, events })).toEqual([]);
  return { before, after, events };
});
