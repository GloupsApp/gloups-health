# The app's side of the domain

What an app that keeps its own session needs to read and write the health
journal: the connection, what it saves, and the outbox that sends what was
written with no network. It imports the domain and Effect UI's shared part, and
nothing that draws: `test/architecture.test.ts` fails on HTML, React Native and
Node.

## Use it

`signedIn({ person, origin, token })` from `@gloups/client/phone` is one Layer
with all of it. The app gives it a `KeyValueStore`, an `HttpClient` and
`PhotoFiles`. Provide it under a key made of the person and the token.

| Module | Holds |
| --- | --- |
| `phone` | The Layer above, and `keptFor` without the connection |
| `connection` | The only place with the token: in the message of a call, in a header of a live read or a photo |
| `GloupsUI` | Every command and view as Effect UI services, for what needs an answer |
| `saved` | `SavedDay`, `SavedBody`, `SavedMe`: live, and kept for a start with no network |
| `Write`, `Outbox` | What can wait, and what waits |
| `waiting` | `Waiting` and `Keep`: the outbox as a query and a command of a component |
| `overlay` | `shownDay` and `shownBody`: a sheet, then the writes it does not show yet |
| `photos` | `photoKey`, the files the app lends, and the photos on the server |
| `storage` | The prefix of every key: `gloups.p.<person>.` |

A screen reads `SavedDay` and `Waiting`, draws `shownDay(…)`, and writes with
`Keep`. It names the meal and the command itself. Never use a command id again
with another input.

`SetKitchen`, `SaveProfile` and `GiveHealthConsent` need an answer, so they go
through `GloupsUI`. So do `AcknowledgeReview` and `UndoReview`: they name no
review, and days later they would act on one the person never saw.

## What the outbox does with an answer

| Answer | The write | The others |
| --- | --- | --- |
| None, no session, or a status of 502 and up | waits | wait; it tries again in a minute |
| `Throttled` or 429 | waits | wait a minute, whoever asks |
| `QuotaExhausted` | waits until `resetsAt`, with later writes on the same meal | go on |
| A crash, or a status that says something of the server (403, 404, 410, 500) | waits 1 minute, 10 minutes, 1 hour, 12 hours, then is dropped as `Broken` | go on, but those on the same meal |
| Any other refusal, or 400, 413, 415, 422 | dropped | go on |

A write is dropped after a week too, as `Expired`. What was dropped stays in the
outbox until `acknowledge`. A photo goes before its write, and is removed from
the server when that write is dropped or given up, unless another write names it
or the server may hold the meal.

A write that landed stays until its sheet has caught up, so no figure steps back.
`shownDay` runs what waits through the domain's own rules, decisions included.

The outbox sends by itself at the start, after each write, and when a wait is
over. The app calls `flush` when it comes to the front or the network is back,
and `retry` when the person asks or has just subscribed.

## Signing out

In this order: `Outbox.clear`, which forgets what waits and frees its files;
close the Layer, which saves as it closes; then erase the storage.

## Checks

```sh
bun run nx run @gloups/client:lint
bun run nx run @gloups/client:typecheck
bun run nx run @gloups/client:test
bun run nx run @gloups/client:test:worker   # on a local workerd, with no account
```

`test/Outbox.property.test.ts` does random things on a phone with a random
network, and checks that what is shown never changes by itself and ends as what
the server holds. Give it more runs after a change to the outbox or the overlay.
