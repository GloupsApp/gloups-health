# The model calls

Everything Gloups asks of a language model. The domain says what it needs in
the ports of [`gloups-domain/src/Ai`](../gloups-domain/src/Ai), and this package
answers them with `effect/ai`, over Cloudflare Workers AI or `@effect/ai-anthropic`.
It imports no database, no route and no host, beyond the adapter of Workers AI:
`test/architecture.test.ts` fails on any other import.

## Two ways to answer

| Import | Layer | Answers with |
| --- | --- | --- |
| `@gloups/ai` | `aiLive(workersAi)` | The provider that `GLOUPS_AI_PROVIDER` names |
| `@gloups/ai/scripted` | `AiScripted` | Invented data, with no key and at no cost |

Both give the same five ports: `MealReader`, `PlanWriter`, `CoachVoice`,
`TipWriter` and `MacroWriter`. The type `AiLayer` holds them to it.

`aiLive` needs an `HttpClient`, the server's `SpendLedger` and its
`EstimateCache`. Its argument gives the Workers AI binding, and is run only when
Cloudflare answers. It reads these settings as it is built, so a Worker that
builds it while it is declared has them bound by the deploy. An empty one counts
as unset. The prompts, the food table and the provider's client are loaded by the
first call of the port that needs them (`src/on-demand.ts`): import none of them
from `src/live.ts`.

| Setting | When it is not set |
| --- | --- |
| `GLOUPS_AI_PROVIDER` | `cloudflare`: Gemma 4 for words and photos, with no key. `anthropic` is Claude |

The others are read only for Claude:

| Setting | When it is not set |
| --- | --- |
| `ANTHROPIC_API_KEY` | Every call fails with `ai_credential_invalid`, and none leaves |
| `ANTHROPIC_API_URL` | `https://api.anthropic.com` |
| `ANTHROPIC_MODEL` | `claude-haiku-5-5`, for words |
| `ANTHROPIC_PHOTO_MODEL` | `claude-sonnet-5-5`, for any call that carries a photo |

A key at hand is no reason to use it: who answers is written in the privacy
policy and in the app's consent, so it changes with them, in one pull request.
Empty the `estimate` table of `LibraryDb` too: it keeps the answers to typed
meals, and does not say which model gave them.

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
| `src/live.ts`, `src/scripted.ts`, `src/provider.ts` | The two Layers, and who answers the first |
| `src/on-demand.ts` | The ports of the first Layer, each loaded when it is asked |
| `src/engine/` | How a call is made: the rounds, the answer as it is written, the failures, the metrics and the price |
| `src/engine/workers-ai.ts`, `src/engine/anthropic.ts` | All that is one provider's own, behind `Models` |
| `src/meals/` | Text, photo and correction, and the food table their figures come from |
| `src/coach/` | The coach: its prompt, its seven tools, its words |
| `src/plans/`, `src/tips/`, `src/macros/` | Ideas, weeks and sessions; tips on a meal; the macros a label left out |
| `src/scripted/` | What the script says |
| `data/ciqual.json` | The food table |
| `eval/` | What scores the prompts, at the expense of the day's allowance |
| `test/golden/` | The requests of the server before this package, byte for byte |

## Conventions

- **The prompts are French and pinned.** `test/golden` fails when one byte of a
  request changes. For English, one instruction goes in a block of its own after
  the cached one. Run an evaluation before and after a change of prompt, then
  put the new requests in `test/golden/requests`. They are Claude's.
  `same-words.test.ts` holds Gemma to the same words, so there is one set.
- **One way to ask for an object**: `ask` in `src/engine/ask.ts`. One Schema
  writes the JSON Schema of the prompt and reads the answer, which is asked for
  once more when it cannot be read. The coach, who answers in words, uses
  `rounds`.
- **The engine answers the tools itself**, once the round that called them is
  over. A tool that does not exist, or an input its tool cannot read, is told to
  the model, which goes on. An answer cut short runs none of its tools: the
  coach's write in the journal. Neither does one that broke once it had begun:
  `workers-ai.ts` looks for that, which the adapter takes for an end.
- **Interrupting a stream is how a call is cancelled.** It closes the provider's
  connection, even before the first word. What Workers AI bills for an answer
  given up is not known.
- **A failure is a code**, never a cause: a provider's error can quote the
  prompt. Spans and metrics hold no prompt, no answer and no argument of a tool.
  `ai_used_up` is Workers AI alone: the free allowance is used up, for
  everybody, for [up to a day](../gloups-server/README.md#model-provider).
  Nothing is asked again after a refusal.
- **A port keeps `capturedEngine`, never its whole context**, or its calls land
  in the trace of whatever built the Layer.
- Every call writes one row in the ledger, however it ends, once a round has
  said what it used. The prices in `src/engine/meter.ts` are list prices. Workers
  AI bills in neurons, $0.011 for 1,000, and nothing on the free plan: a row's
  dollars divided by 0.000011 are the neurons it took of the day's 10,000.
- No test calls a provider: `test/provider-stub.ts` speaks the format of Claude's
  on the loopback address, and `test/workers-ai-stub.ts` that of Workers AI.

## Check it

```sh
bun run nx run @gloups/ai:test
bun run nx run @gloups/ai:lint
bun run nx run @gloups/ai:typecheck
```

## Score the prompts

Both evaluations ask the same ports as production, for someone nothing is known
of. **They spend the same 10,000 neurons a day as production and staging**: about
1,200 for the typed meals and 2,300 for the photos once. So they run by hand,
never in CI, and only when people can do without the AI: what a run takes can be
missing for everyone for up to a day after. They stop at once when the allowance
is used up.

From this package, with `CLOUDFLARE_ACCOUNT_ID` and `CLOUDFLARE_API_TOKEN` in the
environment or in an `.env` file here. The token needs Workers AI, Read and Edit.
To score Claude, which costs money, set `GLOUPS_AI_PROVIDER=anthropic` and
`ANTHROPIC_API_KEY`:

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
