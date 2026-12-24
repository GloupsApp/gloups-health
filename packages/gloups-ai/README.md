# The model calls

Everything Gloups asks of a language model. The domain says what it needs in
the ports of [`gloups-domain/src/Ai`](../gloups-domain/src/Ai), and this package
answers them with `effect/ai` and `@effect/ai-anthropic`. It imports no
database, no route and no host: `test/architecture.test.ts` fails on any other
import.

## Two ways to answer

| Import | Layer | Answers with |
| --- | --- | --- |
| `@gloups/ai` | `AiLive` | The provider |
| `@gloups/ai/scripted` | `AiScripted` | Invented data, with no key and at no cost |

Both give the same five ports: `MealReader`, `PlanWriter`, `CoachVoice`,
`TipWriter` and `MacroWriter`. The type `AiLayer` holds them to it.

`AiLive` needs an `HttpClient`, the server's `SpendLedger` and its
`EstimateCache`. It reads these settings as it is built, so a Worker that builds
it while it is declared has them bound by the deploy. An empty one counts as
unset.

| Setting | When it is not set |
| --- | --- |
| `ANTHROPIC_API_KEY` | Every call fails with `ai_credential_invalid`, and none leaves |
| `ANTHROPIC_API_URL` | `https://api.anthropic.com` |
| `ANTHROPIC_MODEL` | `claude-haiku-5-5`, for words |
| `ANTHROPIC_PHOTO_MODEL` | `claude-sonnet-5-5`, for any call that carries a photo |

`AiScripted` needs nothing and writes nothing in the ledger or the cache.
`GLOUPS_AI_SCRIPT` says how it answers:

| Value | Answers |
| --- | --- |
| `normal`, or not set | At the pace of a model: 1.5 s, then an item each 0.7 s or words each 0.2 s |
| `slow` | Eight times as long, to leave, cancel or lose the network. No macros: they give up after 8 s |
| `failing` | Begins, then fails with `ai_overloaded`. No tips and no macros |
| `no-food` | Finds no food in any sentence or photo. The rest is as usual |

The plate is always the same, and meals to come take the calories they were
asked for. The coach makes the gesture its question calls for: "I ate an apple"
logs a meal, "actually, two" fixes it, "delete it" removes it, "a plate for
tonight" shows one, "a habit to work on" sets the week's lever, "my weight"
reads the readings, and anything else looks back at the week.

## Where things are

| Path | Holds |
| --- | --- |
| `src/live.ts`, `src/scripted.ts` | The two Layers |
| `src/engine/` | How a call is made: the rounds, the answer as it is written, the failures, the metrics and the price |
| `src/meals/` | Text, photo and correction, and the food table their figures come from |
| `src/coach/` | The coach: its prompt, its seven tools, its words |
| `src/plans/`, `src/tips/`, `src/macros/` | Ideas, weeks and sessions; tips on a meal; the macros a label left out |
| `src/scripted/` | What the script says |
| `data/ciqual.json` | The food table |
| `eval/` | What scores the prompts, for money |
| `test/golden/` | The requests of the server before this package, byte for byte |

## Conventions

- **The prompts are French and pinned.** `test/golden` fails when one byte of a
  request changes. For English, one instruction goes in a block of its own after
  the cached one. Run an evaluation before and after a change of prompt, then
  put the new requests in `test/golden/requests`.
- **One way to ask for an object**: `ask` in `src/engine/ask.ts`. One Schema
  writes the JSON Schema of the prompt and reads the answer, which is asked for
  once more when it cannot be read. The coach, who answers in words, uses
  `rounds`.
- **Interrupting a stream is how a call is cancelled.** It closes the provider's
  connection.
- **A failure is a code**, never a cause: a provider's error can quote the
  prompt. Spans and metrics hold no prompt, no answer and no argument of a tool.
- **A port keeps `capturedEngine`, never its whole context**, or its calls land
  in the trace of whatever built the Layer.
- Every call writes one row in the ledger, however it ends, once a round has
  said what it used. The prices are in `src/engine/meter.ts`.
- No test calls the provider: `test/provider-stub.ts` speaks its format on the
  loopback address.

## Check it

```sh
bun run nx run @gloups/ai:test
bun run nx run @gloups/ai:lint
bun run nx run @gloups/ai:typecheck
```

## Score the prompts

Both evaluations ask the same ports as production, for someone nothing is known
of. They cost money, so they run by hand and never in CI. From this package,
with a key in the environment or in an `.env` file here:

```sh
bun eval/run-eval.ts                   # 20 typed meals
bun eval/fetch-photos.ts               # once, 13 MB
bun eval/run-photo-eval.ts --runs 3    # 30 weighed dishes, three times each
```

`--depth` sends what a phone's depth sensor would measure. `--scripted` runs
either one on `AiScripted`, to try the script itself for free. The figure to
watch is the mean error on calories, `kcal MAPE`. The tokens and the cost come
from the ledger.

Typed meals must stay under 20 percent. The photos are of a US cafeteria seen
from above ([Nutrition5k](https://github.com/google-research-datasets/Nutrition5k),
CC BY 4.0): compare two prompts with them, rather than read the error itself.

## Build the food table

`data/ciqual.json` comes from the [2020 Ciqual table of
ANSES](https://zenodo.org/records/4770600). Unzip its XML export somewhere
outside the repository, then:

```sh
bun scripts/build-ciqual.ts <folder>
```

Another edition moves the figures of everyone's estimates: run the evaluations
before it goes in.
