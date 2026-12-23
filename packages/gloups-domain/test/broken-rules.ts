import type * as Aggregate from '@alchemy.run/domain/Aggregate';
import * as Prove from '@alchemy.run/domain/Prove';
import * as NodeServices from '@effect/platform-node/NodeServices';
import * as Arr from 'effect/Array';
import * as Effect from 'effect/Effect';

type Judged = readonly { readonly command: string; readonly verdict: Prove.Verdict }[];

/** Each command after which the rule is not known to hold: with lists as long as were tried is enough. */
function unkept(rule: string, commands: Judged): string[] {
  const loose = Arr.filter(commands, ({ verdict }) => verdict._tag !== 'Proved' && verdict._tag !== 'Bounded');
  return Arr.map(
    loose,
    ({ command, verdict }) =>
      `${rule}: ${verdict._tag} for ${command}${'reason' in verdict ? `, as ${verdict.reason}` : ''}`,
  );
}

/**
 * What the prover holds against an aggregate: a rule broken or not read, a
 * state out of its schema, a command that dies or never does anything, or a
 * line the real code does otherwise. Empty when every command keeps every rule.
 */
export const brokenRules = Effect.fn('brokenRules')(function* (aggregate: Aggregate.Any, options: Prove.Options) {
  const report = yield* Prove.report(aggregate, { suggest: false, ...options });
  return [
    ...unkept(
      'the state stays in its schema',
      Arr.map(report.commands, ({ command, schema }) => ({ command, verdict: schema })),
    ),
    ...Arr.map(
      Arr.filter(report.commands, ({ accepted, dies }) => accepted === false || dies !== undefined),
      ({ command }) => `${command} dies, or never does anything`,
    ),
    ...Arr.map(
      Arr.filter(report.invariants, ({ initial }) => !initial),
      ({ name }) => `${name} is broken from the start`,
    ),
    ...Arr.flatMap([...report.invariants, ...report.transitions], ({ commands, name }) => unkept(name, commands)),
    ...report.agreement.differs,
  ];
}, Effect.provide(NodeServices.layer));
