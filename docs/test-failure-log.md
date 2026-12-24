# Test failure log

From 2026-12-10 to 2026-12-24, every test failure that someone fixes gets one
row here. The log decides which tests earn their CI time.

When a test fails, it either caught something or it didn't:

- **Caught regression**: the code was wrong, and the test stopped it reaching
  main. The fix is in the code.
- **Change detector**: the code was right, and the test failed only because it
  restates the implementation: a snapshot, a mock call order, a copy string, or
  a private shape. The fix is in the test.

## After 2026-12-24

1. Delete each test file whose rows are all change detectors.
2. Add the pattern those files share to [`AGENTS.md`](../AGENTS.md) as banned,
   so new tests don't repeat it.
3. Keep every test for authorization, privacy, migrations or concurrency, even
   if its rows are all change detectors.

## Log

| Date       | Test file                                                  | Test                                                                           | Kind            | Why                                                                                                                                                  |
| ---------- | ---------------------------------------------------------- | ------------------------------------------------------------------------------ | --------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| 2026-12-23 | `packages/gloups-server/test/worker/photos.test.ts`        | what is not a photo of an allowed size, at an allowed width, is refused        | Change detector | The Worker refuses a photo that is too large before it is all sent, so the sender sometimes sees the connection close instead of the 413.            |
| 2026-12-23 | `packages/gloups-domain/test/Api.test.ts`                  | has the readings of their days counted on their account                        | Change detector | The account now names a run after its day as well as its reading. The test, written on another branch, still expected the bare reading id.           |
| 2026-12-23 | `packages/gloups-domain/test/Body.prove.test.ts`           | a body keeps its rules after each of its commands                              | Change detector | The lines it forgives now end with the prover's reason, and its pattern expected them to stop at the command.                                        |
| 2026-12-23 | `packages/gloups-domain/test/Day.prove.test.ts`            | a day keeps its rules after PlanMeal, and after SplitMeal                      | Change detector | New limits on a plan, and a list of lines made by a function the prover was told to skip, left it unable to decide. No rule was broken.              |
| 2026-12-24 | `packages/gloups-server/test/worker/edge.test.ts`          | and nobody else gives a route a name of their own                              | Change detector | It counted on a sign-in that another test had made, and failed when the random order put it first.                                                   |
| 2026-12-24 | `packages/gloups-server/test/agents.e2e.test.ts`           | lets a connected agent log a meal and read the day back                        | Change detector | It read the meal's day off a UTC time, so it failed each night between midnight in Paris and midnight UTC.                                           |
| 2026-12-24 | `packages/gloups-client/test/overlay.test.ts`              | every write of the Api can wait, but those that need an answer or name nothing | Change detector | The Api now serves the kitchen, the coach and the erasure, and the list it pins had none of them.                                                    |
| 2026-12-24 | `packages/gloups-client/test/Outbox.property.test.ts`      | what someone sees never steps back, and is what the server holds in the end    | Change detector | The server's model now reads plates and reviews budgets by itself, and the test holds the phone's own writes to the server's state.                  |
| 2026-12-24 | `packages/gloups-domain/test/Coach.turn.story.test.ts`     | two stories of ClearThread                                                     | Change detector | A cleared thread now names its turns until they are deleted, and records that they were. The stories list every event.                               |
| 2026-12-24 | `packages/gloups-domain/test/Api.test.ts`                  | leaves out the commands only the server sends                                  | Change detector | StrikeTurns is new, and only the server sends it.                                                                                                    |
| 2026-12-24 | `packages/gloups-mobile/test/telemetry/telemetry.test.ts`  | the events, four tests that counted the first screen                           | Change detector | The tabs now count themselves, so a closed screen is counted as the tab under it. What follows the routes counts no `home` any more.                 |
| 2026-12-24 | `packages/gloups-mobile/test/tabs.play.test.ts`            | the tabs count each one that is opened, once                                   | Change detector | The first tab is now counted by the tabs, and not by its route.                                                                                      |
| 2026-12-24 | `packages/gloups-mobile/test/session/leaving.play.test.ts` | sam signs out, and erases everything                                           | Change detector | The phone now keeps which privacy policy was read on it, so one more key is left.                                                                    |
| 2026-12-24 | `packages/gloups-mobile/test/meals/plate.test.ts`          | tells a spent allowance from a server that broke                               | Change detector | A question that waits for tomorrow has a name of its own now, since it is kept.                                                                      |
| 2026-12-24 | `packages/gloups-server/test/worker/photos.test.ts`        | the photos sent and read back                                                  | Change detector | The photos route now takes a JPEG only, and the photos these tests sent were a few bytes of nothing.                                                 |
| 2026-12-24 | `packages/gloups-mobile/test/meals/log.test.ts`            | a sentence that came with the route is asked about once                        | Change detector | It held the fault itself: a link could spend an analysis. A sentence in a link now waits to be sent.                                                 |
| 2026-12-24 | `packages/gloups-domain/test/Api.test.ts`                  | leaves out the views only the server reads                                     | Change detector | The Api no longer serves the week's plans, which no client read.                                                                                     |
| 2026-12-24 | `packages/gloups-mobile/test/session/leaving.play.test.ts` | keeps Health of an account that outlived its erasing                           | Change detector | It jumped 20 days, and every timer of the app rang for each second of them: 36 s here, over the limit on a runner. Three minutes pass the same rule. |
| 2026-12-24 | `packages/gloups-mobile/test/meals/meal.test.ts`           | a meal that moves to yesterday stays on the screen                             | Change detector | It read a time of Paris on a runner at UTC. The tests now keep one time zone.                                                                        |
| 2026-12-24 | `packages/gloups-server/test/import/import.test.ts`        | the whole import                                                               | Change detector | Docker tells how a download goes on a machine without the image, and the test took it for the container's name.                                      |
| 2026-12-24 | `packages/gloups-domain/test/Reading.runs.test.ts`         | reads the plate again, and keeps nothing of what the first run saw             | Change detector | It waited 500 turns, and digests are worked out on another thread: on a busy machine that took up to 1,855. A turn now counts only between digests.  |
| 2026-12-24 | `packages/gloups-mobile/test/plans/session-page.test.ts`   | has the phone ring for a timer, until its step is done                         | Change detector | It holds the words of the alert. A banner cut off "time's up" after a long name, so they now come first.                                             |
| 2026-12-24 | `packages/gloups-mobile/test/format/macros.test.ts`        | names each macro in the language it is asked for                               | Change detector | The dot of an abbreviation is part of the word now: English wrote "Fat."                                                                             |
| 2026-12-24 | `packages/gloups-mobile/test/meals/plate-view.test.ts`     | shows one figure, and says it is an estimate                                   | Change detector | The same dot, in "52 g carbs."                                                                                                                       |
