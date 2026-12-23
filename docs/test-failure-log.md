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

| Date       | Test file                                           | Test                                                                    | Kind            | Why                                                                                                                                        |
| ---------- | --------------------------------------------------- | ----------------------------------------------------------------------- | --------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| 2026-12-23 | `packages/gloups-server/test/worker/photos.test.ts` | what is not a photo of an allowed size, at an allowed width, is refused | Change detector | The Worker refuses a photo that is too large before it is all sent, so the sender sometimes sees the connection close instead of the 413.  |
| 2026-12-23 | `packages/gloups-domain/test/Api.test.ts`           | has the readings of their days counted on their account                 | Change detector | The account now names a run after its day as well as its reading. The test, written on another branch, still expected the bare reading id. |
