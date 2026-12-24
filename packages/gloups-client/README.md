# The app's side of the domain

What an app that keeps its own session needs to read and write the health
journal: the connection, what it saves, and the outbox that sends what was
written with no network. It imports the domain and Effect UI's shared part, and
nothing that draws: `test/architecture.test.ts` fails on HTML, React Native and
Node.

## Use it

`keptFor(person)` from `@gloups/client/phone` is one Layer with all of it, over
`nativeConnection({ origin, token })` from `@gloups/client/connection`. The app
gives them a `KeyValueStore`, an `HttpClient` and `PhotoFiles`. Provide them
under a key made of the person and the token.

| Module | Holds |
| --- | --- |
| `phone` | `keptFor`, above |
| `connection` | The only place with the token: in the message of a call, in a header of a live read or a photo |
| `GloupsUI` | Every command and view as Effect UI services, for what needs an answer |
| `saved` | `SavedDay`, `SavedBody`, `SavedMe`, `SavedShopping`, `SavedFavorites`, `SavedCooking`, `SavedHabits`, `SavedMonth`: live, and kept for a start with no network |
| `Write`, `Outbox` | What can wait, and what waits |
| `waiting` | `Waiting` and `Keep`: the outbox as a query and a command of a component. `entriesOf` reads the first |
| `overlay` | `shownDay`, `shownBody`, `shownShopping` and `shownFavorites`: a sheet, then the writes it does not show yet |
| `photos` | `photoKey`, the files the app lends, and the photos on the server |
| `storage` | The prefix of every key: `gloups.p.<person>.` |

A screen reads `SavedDay` and `Waiting`, draws `shownDay(…)`, and writes with
`Keep`, or in a service with `Outbox.add`. Either names the command by itself:
give a `commandId` only to look for the write in `Waiting`, and never use one
again with another input. `newId` names a meal or a line. A write that has begun
is stored even if its screen closes, but one still queued goes with it. So a sheet or a composer that closes as it
saves hands its draft to the component that opened it, which runs `Keep`.

A week, or any run of days, is one `SavedDay` for each: `queryMany` in a
component, then `shownDay(…).plans`. There is no saved `WeekPlan`. A write leaves
the outbox once its day is stored, and a week stored apart could then miss it at
the next start with no network. `test/WeekScreen.test.ts` is such a page.

The other sheets are read with the domain's own functions: `byUse` for the
favourites, `draftAt` and `currentAt` for the cooking sessions. A shopping line
says what it is for in `usedFor`, or else in `plannedFor.title`. `SavedHabits`
shows no write that waits.

`UseFavorite` goes with `uses`, as the screen shows them, so that a use whose
answer was lost is not counted twice. `StockUp` names its lines after its
command id: they can be ticked before the server hears of them. Check
`MAX_FAVORITES` before `PinFavorite`: past it nothing shows, and the write is
dropped.

What needs an answer goes through `GloupsUI`: `ChangeKitchen`, `SaveProfile`,
`GiveHealthConsent`, and all that asks something of the kitchen or the coach
(`AskKitchen`, `ConfirmBatch`, `CallOffBatch`, `StartOver`, `AskCoach`). So do
`AcknowledgeReview` and `UndoReview`: they name no review, and days later they
would act on one the person never saw.

What changes the plans of some days goes through `Outbox.inTurn`: `StartOver`,
`ConfirmBatch` and `CallOffBatch`. It sends what waits on those plans and on the
shopping list when it is called, then the command, and holds the other writes
until the answer. A planned meal eaten then taken off is among the first, since
its plan is to be eaten again. What is written after the call goes after the
command. It waits for no photo and no other day. When something before it cannot go, it fails
with `StillWaiting` and the command is not sent.

## What the outbox does with an answer

| Answer | The write | The others |
| --- | --- | --- |
| None, one that is not in our words (the page of a hotel's network), no session, or a status of 502 and up | waits | wait; it tries again in a minute |
| `Throttled` or 429 | waits | wait a minute, whoever asks |
| `QuotaExhausted` | waits until `resetsAt`, with later writes on the same meal | go on |
| A crash, or a status that says something of the server (403, 404, 410, 500) | waits 1 minute, 10 minutes, 1 hour, 12 hours, then is dropped as `Broken` | go on, but those on the same meal, or the same list |
| `PlanNotFound` for a planned meal that was eaten | becomes a `LogMeal` of what the plan said | go on |
| Any other refusal, or 400, 413, 415, 422 | dropped | go on |

That `LogMeal` can be a second meal: when two phones ate the same plan and one
then planned something else, the day no longer says that the dish was eaten. Two
meals can be mended by hand, and a lost one cannot. The entry keeps its
`commandId` and goes under `sentAs`.

A dropped `PlanMeal` takes with it what was bought for that dish and the meal it
became: the server may hold another plan for that moment, and would act on it.

A write is dropped after a week too, as `Expired`. What was dropped stays in the
outbox until `acknowledge`. A photo goes before its write, and is removed from
the server when that write is dropped or given up, unless another write names it
or the server may hold the meal.

A stored write that this version of the app cannot read is kept as it is, under
`unread`, and tried again at each start. The banner tells of it with what was
dropped, and `acknowledge` lets both go.

A write that landed stays until its sheet has caught up and is stored, so no
figure steps back, not even in an app that is killed.
`shownDay` runs what waits through the domain's own rules, decisions included.

The outbox sends by itself at the start, after each write, and when a wait is
over. The app calls `flush` when it comes to the front or the network is back,
and `retry` when the person asks or has just subscribed.

## Signing out

In this order: `Outbox.clear`, which forgets what waits, stops what is on its
way, frees every file and removes from the server the photos of meals never sent;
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
