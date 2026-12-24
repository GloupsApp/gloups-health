import type * as Aggregate from '@alchemy.run/domain/Aggregate';
import type * as Decision from '@alchemy.run/domain/Decision';
import * as Prove from '@alchemy.run/domain/Prove';
import * as NodeServices from '@effect/platform-node/NodeServices';
import * as Arr from 'effect/Array';
import * as Effect from 'effect/Effect';

interface Judged {
  readonly command: string;
  readonly verdict: Prove.Verdict;
}

interface Options extends Prove.Options {
  /**
   * The commands the prover cannot follow, held to the rules by a test of their
   * own. Not followed is all they are forgiven: a rule it sees broken counts.
   */
  readonly unfollowed?: readonly string[];
}

/** Whether the rule is known to hold: with lists as long as were tried is enough. */
const isKept = ({ _tag }: Prove.Verdict) => _tag === 'Proved' || _tag === 'Bounded';
const isUnfollowed = ({ _tag }: Prove.Verdict) => _tag === 'Unknown' || _tag === 'NotTranslated';

/** Each command after which the rule is not known to hold. */
function unkept(rule: string, commands: readonly Judged[], unfollowed: readonly string[] = []): string[] {
  const loose = Arr.filter(
    commands,
    ({ command, verdict }) =>
      !isKept(verdict) && !(isUnfollowed(verdict) && Arr.contains(unfollowed, command)),
  );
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
export const brokenRules = Effect.fn('brokenRules')(function* (
  aggregate: Aggregate.Any,
  { unfollowed, ...options }: Options,
) {
  const report = yield* Prove.report(aggregate, { suggest: false, ...options });
  return [
    ...unkept(
      'the state stays in its schema',
      Arr.map(report.commands, ({ command, schema }) => ({ command, verdict: schema })),
      unfollowed,
    ),
    ...Arr.map(
      Arr.filter(report.commands, ({ accepted, dies }) => accepted === false || dies !== undefined),
      ({ command }) => `${command} dies, or never does anything`,
    ),
    ...Arr.map(
      Arr.filter(report.invariants, ({ initial }) => !initial),
      ({ name }) => `${name} is broken from the start`,
    ),
    ...Arr.flatMap([...report.invariants, ...report.transitions], ({ commands, name }) =>
      unkept(name, commands, unfollowed),
    ),
    ...report.agreement.differs,
  ];
}, Effect.provide(NodeServices.layer));

/** The same for a decision, against the rules of everything it reads and its own. */
export const brokenByDecision = Effect.fn('brokenByDecision')(function* (
  decision: Decision.Any,
  options: Prove.DecisionOptions,
) {
  const { accepted, agreement, decision: command, dies, rules, schema } = yield* Prove.decisionReport(decision, options);
  return [
    ...unkept('every state stays in its schema', [{ command, verdict: schema }]),
    ...(accepted === false || dies !== undefined ? [`${command} dies, or never does anything`] : []),
    ...Arr.flatMap(rules, ({ name, verdict }) => unkept(name, [{ command, verdict }])),
    ...agreement.differs,
  ];
}, Effect.provide(NodeServices.layer));
