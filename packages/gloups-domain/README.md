# The domain

Every rule of Gloups, as one [`@alchemy.run/domain`][docs] model. It imports
`effect` and `@alchemy.run/domain` and nothing else, so the server hosts it and
the phone runs the same rules offline. `test/architecture.test.ts` fails on any
other import.

[docs]: https://alchemy.run/domain

## Where things are

| Path | Holds |
| --- | --- |
| `src/*.ts` | Who a person is, what they may touch, and the outside systems |
| `src/rules/` | Pure functions and the shapes they share. No model, no clock |
| `src/<Subdomain>/` | One folder per subdomain, one block per file: `<Noun>.<kind>.ts` |
| `src/Ai/` | The ports the model calls answer, and the shapes of their answers. `@gloups/ai` implements them |
| `test/` | Stories (`*.story.test.ts`), proofs (`*.prove.test.ts`), what only a real host shows (`*.workerd.ts`), and `rules/` |

Import a file by its name: `@gloups/domain/rules/day`. There is no barrel file.
A package whose tests host the whole model takes its outside systems from
`@gloups/domain/testing/silence`, where nobody ever answers.
It waits for it with `@gloups/domain/testing/turns`, which counts work and never
time: a digest or a file is on another thread, and a busy machine keeps it there
for as long as it likes.

## Conventions

- **Time is whole milliseconds** (`Instant`), and a calendar day is a
  `YYYY-MM-DD` string. No rule reads a clock: it takes `now`. In `decide`, that
  is the third argument, never `DateTime.now`.
- **Every id starts with a person's id**, which a dot ends. Commands call
  `mustOwn(id, isId)`, and views `View.toLayer(ownedView(isId))`. `isId` says
  what a whole id looks like there (`isPersonId` for one keyed by the person):
  without it, someone could open an instance that no export or erasure finds.
- **A view's check runs in the Api, not in the process.** A policy or a query
  that reads a view through its service gets it whoever asks: it checks the
  person itself, or builds the key from them.
- **A view keeps every input it is given, and every event it passes on**, for as
  long as it lives. One that lives as long as the account reads events, never a
  sheet, which would bring the whole day each time.
- **A view's key comes from the event or its source, never from its time.** A
  caller that waits for a write is given the wrong key, and waits in vain.
- **A new aggregate needs a rewrite in `src/Erasure/Forget.rewrite.ts`** and its
  place in `ForgetPerson`: `test/Erasure.story.test.ts` fails without both, and
  without a line for each new view. A new Day event that can begin a day goes in
  `Shelf`, where an erasure looks.
- **What is out of sight must stay findable until it is deleted.** A saga that
  deletes takes each step with `untilDone`, and the aggregate keeps the ids
  until then, as `CoachThread.forgetting` does. A policy that writes from its
  event alone first reads its source: an erasure may have come before it.
- **`GloupsApi` serves only what it names**, and a command only the server sends
  is never named there.
- **Shapes in `rules/` set no limits**, because events are kept for ever and
  hold rows logged under older rules. Lengths and ranges belong to the input of
  a command.
- **Totals are read, never stored**: `totalsOf`, `daySummary`, `progressReport`.
- `Throttle` goes after `Session` on every command and query of `GloupsApi`: a
  write is cheap, but a day it opens is a Durable Object that stays.
- Declare an outside system as a constant,
  `export const PhotoStore = Domain.ExternalSystem(…)`. As a class, its calls'
  need for the host reads to the linter as a leaked dependency.
- **A policy that asks the model** follows `src/Reading/ReadingPlate.policy.ts`.
  Its commands are named after the run, since a model never writes the same words
  twice. It schedules a deadline, asks twice at most, and looks at what it writes
  to every second, so that a cancel also stops a model that says nothing.

`BodyFacts`, `DayFacts` and `JournalDay` are what the rules read of a person, a
day and a month. The state of the aggregates and views must fit them, so
`daySummary({ date, day, body, now })` takes a day and a body as they are shown.

The app ships a JavaScript engine without `Array.prototype.toSorted`: sort a
copy, `[...items].sort(…)`.

## Checks

```sh
bun run nx run @gloups/domain:lint
bun run nx run @gloups/domain:typecheck
bun run nx run @gloups/domain:test
bun run nx run @gloups/domain:test:worker    # on a local workerd, with no Cloudflare account
bun run nx run @gloups/domain:verify         # the proofs, which take minutes
bun run nx run @gloups/domain:verify:quick   # all but the longest, as pull requests run them
```

A story waits until its policies are done, so it cannot show a model that says
nothing: `test/Reading.runs.test.ts` moves the clock instead, and
`test/Reading.workerd.ts` lets it run.

Tests run with Vitest under Node: the prover does not run under Bun. Every
command of `Day` is proved in a process of its own, named `<group>.<command>`:
`--project 'DayOfMeals.LogMeal'` runs one.

A decision that has more paths than the prover follows is sent on random states
instead, and held to the same rules: `Day.decisions.verify.test.ts` for the
three of `Day`, `Gloups.decisions.verify.test.ts` for the others.
`Gloups.proofs.test.ts` fails when an aggregate is in no proof, or a decision in
neither: a search that only reads an aggregate does not count for it.
`Gloups.verify.test.ts` sends a few random commands in a row through the whole
model, with all that reacts to them. A failure ends with a `Replay` line: give it
to the test as `arbitrary: { replay: … }` to run that case again.

`test/rules/golden/days.json` is what the server showed for two hundred
synthetic days before the rebuild. It is not a snapshot to refresh when a test
fails: `scripts/capture-days.ts` writes it from a checkout of `56d77f2`, with its
dependencies installed and `bun run contracts:build` run.

`test/Export.golden.json` is what that server exported of the synthetic person of
`test/Export.kept.ts`. `scripts/capture-export.ts` writes it, and says how.
