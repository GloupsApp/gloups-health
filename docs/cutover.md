# Moving production to the new server

This is the owner's runbook. It moves Gloups from the old server (its own
Worker, Hyperdrive and a Neon database) to the new one (Durable Objects and D1,
on Cloudflare alone). Follow it from top to bottom. Every step says what to
type, what to expect, and how to stop there.

Run everything from the root of the repository, on `main`, in one terminal, so
that what one step sets is there for the next.

## How it works

Both servers run side by side. One GitHub variable, `GLOUPS_CUTOVER`, says who
answers `api.gloups.app` and `my.gloups.app`:

| Value          | Who answers                | What people see                                 |
| -------------- | -------------------------- | ----------------------------------------------- |
| unset or `off` | the old server             | Gloups as today                                 |
| `importing`    | the new one, to the import | nothing works; phones keep what they had to say |
| `open`         | the new server             | the new Gloups                                  |

A change of the variable does nothing until production is deployed again.

The old database is only ever read. Until step 8 you can go back at once, and
nobody loses anything.

To see who answers at any time:

```sh
curl -s -X POST https://api.gloups.app/meals; echo
```

| Answer                                           | Who                      |
| ------------------------------------------------ | ------------------------ |
| something with `401`                             | the old server           |
| `{"statusCode":503,"message":"moving"}`          | the new one, importing   |
| `{"statusCode":503,"message":"update_required"}` | the new one, open to all |

### Deploying production

Several steps say **deploy production**. It is always this:

```sh
gh workflow run deploy.yml --ref main -f stage=prod -f action=deploy
sleep 10
gh run watch --exit-status "$(gh run list --workflow deploy.yml --event workflow_dispatch --limit 1 --json databaseId --jq '.[0].databaseId')"
```

It ends with a green tick after a few minutes, or up to 45 the first time. If it
ends in red, nothing further moves: read the log with
`gh run view --log-failed`, and stay on the step you are on. A merge to `main`
deploys production too, so **merge nothing between steps 6 and 8**.

### The import

One script does all of it:

```sh
bun packages/gloups-server/scripts/import-neon/main.ts --dry-run   # rehearse on this machine, write nothing
bun packages/gloups-server/scripts/import-neon/main.ts --apply     # copy what is not there yet
bun packages/gloups-server/scripts/import-neon/main.ts --verify    # compare the copy with the old database
bun packages/gloups-server/scripts/import-neon/main.ts --erased    # only for going back
```

It prints names of tables, counts, ids and short digests: never an address, a
weight or a meal. It ends with exit code 0, or with a list of problems and a
last line that says what to do. You can stop it with Ctrl-C and start it again
at any time: it goes on from where it was.

## 1. Check that the old server would survive

This was PL-0. The old API, its Hyperdrive and the old web must be marked as
kept, or the first deploy of the new code deletes them.

```sh
for name in GloupsApi GloupsHyperdrive GloupsWeb; do
  bun alchemy state read "Gloups/prod/$name" | grep -i removalPolicy
done
```

Expect `retain` three times. If one is missing, **stop**: merge and deploy the
branch `rebuild/pl-0` first, then look again.

Then check the rest:

- The Cloudflare account is on Workers Paid (dashboard, Workers & Pages, Plans).
  The free plan allows too few database queries for the import.
- The token GitHub deploys with may write D1. This gives it that right:

  ```sh
  bun alchemy deploy --config stacks/github.ts --profile admin
  ```

- These ten settings exist, or production refuses to deploy: the secrets
  `BETTER_AUTH_SECRET`, `ANTHROPIC_API_KEY`, `GOOGLE_CLIENT_SECRET`,
  `APPLE_PRIVATE_KEY` and `REVENUECAT_WEBHOOK_SECRET`, and the variables
  `GOOGLE_CLIENT_IDS`, `APPLE_AUDIENCES`, `APPLE_WEB_SERVICE_ID`,
  `APPLE_TEAM_ID` and `APPLE_KEY_ID`.

  ```sh
  gh secret list; gh variable list
  ```

- `GLOUPS_CUTOVER` is **not** in that list of variables. If it is there:
  `gh variable delete GLOUPS_CUTOVER`.

To stop here: do nothing. Nothing has changed.

## 2. Put the new server beside the old one

First look at the plan, from the branch that is about to be merged. It wants
the ten settings, which only GitHub knows. Placeholders do for a plan:

```sh
APPLE_PRIVATE_KEY="$(openssl genpkey -algorithm EC -pkeyopt ec_paramgen_curve:P-256 | sed '1d;$d' | tr -d '\n')" \
BETTER_AUTH_SECRET="$(openssl rand -hex 32)" \
ANTHROPIC_API_KEY=plan GOOGLE_CLIENT_IDS=plan GOOGLE_CLIENT_SECRET=plan \
APPLE_AUDIENCES=plan APPLE_WEB_SERVICE_ID=plan APPLE_TEAM_ID=plan APPLE_KEY_ID=plan \
REVENUECAT_WEBHOOK_SECRET=plan REVENUECAT_API_KEY=plan \
REVENUECAT_PROJECT_ID="$(gh variable get REVENUECAT_PROJECT_ID)" \
bun run plan -- --stage prod
```

Expect:

- `GloupsApi`, `GloupsHyperdrive`, `GloupsWeb` and `GloupsDb` as **orphaned**:
  they keep running, and are forgotten.
- **Nothing** as delete or replace. If anything is, **stop** and do not merge.

Then merge the rebuild. The merge deploys production. When it is green, the old
server still answers (`curl` above: `401`), and the new one waits, closed.

Load the food catalogue, which the import does not copy because it has its own
file. `LibraryDb` is in the list that the first command prints: copy its id.

```sh
cf d1 list
bun packages/gloups-server/scripts/catalogue/build.ts
CLOUDFLARE_ACCOUNT_ID=<account id> CLOUDFLARE_API_TOKEN=<token with D1 Write> \
  bun packages/gloups-server/scripts/catalogue/load.ts --database <LibraryDb id> --file .catalog/catalog-fr.sqlite.gz
```

Expect a last line such as `612345 products loaded in 41 imports`.

To stop here: do nothing. The new server is closed, and nobody reaches it.

## 3. Rehearse on this machine

Copy the address of the old database from Neon: project `GloupsDb`, Connect,
with **Connection pooling off**. This keeps it out of the shell's history. Paste
it, then press Enter:

```sh
read -rs NEON_DATABASE_URL && export NEON_DATABASE_URL
bun packages/gloups-server/scripts/import-neon/main.ts --dry-run
```

It reads the whole old database, moves everyone into a new journal in this
machine's memory, and compares what each person could export before and after.
Nothing is sent or written anywhere. Expect one line for each table, one for
each person, and at the end:

```
Everything fits: 7 people can move. Nothing was written.
```

A table can say that some of its rows are left behind. Only `product`,
`additive` and `estimate` can, and it is fine: they are kept answers the old
server could not read any more either, and they are asked for again when needed.

Anything else is a list of problems, and the import will not start until each
one is settled in the old database, with Neon's SQL editor:

| It says                                              | What to do                                                                                                                   |
| ---------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| `users <id> has no email address`                    | Nobody can sign in to it, so it is an account from before sign-in existed. Delete it: `DELETE FROM users WHERE id = '<id>';` |
| `<table> <row> of <id> does not fit the new journal` | Look at that row. Correct it or delete it. If many rows of one table are listed, stop: the import has to learn them.         |
| `the export of <id> differs in <part>`               | Something of this person would change. Stop: the import has to be corrected.                                                 |
| `... is a table nobody decided about`                | Something was added to the old server since the import was written. Stop: the import has to learn it.                        |

Run it again after each correction. A second run can name other rows: some
problems only show once the first ones are gone.

To stop here: `unset NEON_DATABASE_URL`. Nothing has changed.

## 4. Rehearse on Cloudflare

The same move, with the real data, on a copy of the new server that exists for
an hour. Make the import's secret first. Keep this terminal open until step 8:

```sh
export GLOUPS_IMPORT_SECRET="$(openssl rand -hex 32)"
printf %s "$GLOUPS_IMPORT_SECRET" | gh secret set GLOUPS_IMPORT_SECRET
```

Deploy the stage `staging`, importing:

```sh
gh workflow run deploy.yml --ref main -f stage=staging -f action=deploy -f cutover=importing
sleep 10
gh run watch --exit-status "$(gh run list --workflow deploy.yml --event workflow_dispatch --limit 1 --json databaseId --jq '.[0].databaseId')"
export STAGING_API="$(bun alchemy state read "Gloups/staging/output" | jq -r .apiUrl)"
export STAGING_WEB="$(bun alchemy state read "Gloups/staging/output" | jq -r .webUrl)"
echo "$STAGING_API $STAGING_WEB"
```

Expect two `workers.dev` addresses. Copy, then compare. Its bucket holds no
photo, so the comparison leaves them out:

```sh
time bun packages/gloups-server/scripts/import-neon/main.ts --apply --api "$STAGING_API"
time bun packages/gloups-server/scripts/import-neon/main.ts --verify --api "$STAGING_API" --without-photos
```

Expect `... written.` from the first and `Everything is the same.` from the
second. **Add up the two times**: that is how long Gloups will be closed, plus
two deploys. If it is over 40 minutes, stop and say so before step 6.

If people used Gloups between the two commands, the second one names what they
wrote. Run `--verify` in a quiet moment, or expect only their rows in the list.

Now open the copy:

```sh
gh workflow run deploy.yml --ref main -f stage=staging -f action=deploy -f cutover=open
sleep 10
gh run watch --exit-status "$(gh run list --workflow deploy.yml --event workflow_dispatch --limit 1 --json databaseId --jq '.[0].databaseId')"
```

Check two things.

1. Open `$STAGING_WEB` in a browser and sign in **with an email address and a
   password**. Apple and Google only know production's address, so they fail
   here. You should see your account.
2. A session made on the old server still works. **This one matters most**: if
   it did not, every phone would sign itself out and drop its waiting meals.
   Sign in on `https://my.gloups.app`, open the browser's developer tools, then
   Application, Cookies, and copy the value of
   `__Secure-better-auth.session_token`. Paste it here and press Enter:

   ```sh
   read -rs OLD_SESSION
   curl -s -H "Authorization: Bearer $OLD_SESSION" "$STAGING_API/api/auth/get-session" | jq .user.id
   unset OLD_SESSION
   ```

   Expect your id. If it says `null`, **stop**: do not go on to step 6.

Destroy the copy the same day. It holds real data, and the workflow refuses to
do it for you:

```sh
bun run destroy -- --stage staging
```

Read the list it shows before you say yes: every line must be of the stage
`staging`.

To stop here: destroy the copy. Production never noticed.

## 5. Get the phones ready

- Upload the new build to TestFlight, but **do not give it to the testers yet**.
  It only knows the new server. Turn off automatic distribution for the group.
- Ask the testers to open the app they have once, with a connection, and to wait
  a minute, so that the meals waiting in it are sent.
- Tell them when Gloups will be closed, and for how long.
- Have the branch `rebuild/pl-11-privacy` ready to merge, with today's date in
  it. The app tells people of the new policy from the day in `POLICY`
  (`packages/gloups-mobile/src/session/services/policy-notice.ts`): it must be
  the same day.

To stop here: tell the testers it is put off.

## 6. Close Gloups

From here to the end of step 8, stay under an hour: the store tries to send a
purchase again five times over about 80 minutes.

```sh
gh variable set GLOUPS_CUTOVER --body importing
```

**Deploy production**, wait one minute for what was under way to end, then:

```sh
curl -s -X POST https://api.gloups.app/meals; echo
curl -s -o /dev/null -w '%{http_code}\n' https://api.gloups.app/healthz
```

Expect `{"statusCode":503,"message":"moving"}`, then `200`.

While it is importing, the new server answers `503` with `Retry-After: 300` to
everyone and everything, but the health check and the import, which must carry
the secret. The pages of `my.gloups.app` may still show, and nothing works
there. Phones keep what they have to send.

To stop here: see [Before step 8](#before-step-8).

## 7. Move everything

```sh
bun packages/gloups-server/scripts/import-neon/main.ts --apply
```

Expect a line for each table and each person, then the number written:

```
user                                  7 written of 7 rows
session                               9 written of 9 rows
...
0b8f6a44-9f0e-4d51-8f0b-2f4f0b6f3f11  212 written of 212 histories
...
1834 written.
```

If it stops, for whatever reason, run it again. It skips what is there. When all
of it is there, it says `0 written.`

```sh
bun packages/gloups-server/scripts/import-neon/main.ts --verify
```

It reads everything back, and writes nothing. Expect `same` on every line and,
at the end:

```
photos                                431 of 431 are in the bucket
Everything is the same.
```

**Both must succeed.** What it can say instead:

| It says                                                                   | What to do                                                                                                                                                                                                                           |
| ------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `... answered 503: it is not importing`                                   | The deploy of step 6 did not reach it. Wait a minute, check with `curl`, deploy again.                                                                                                                                               |
| `... refused GLOUPS_IMPORT_SECRET`                                        | This terminal's secret is not the one GitHub has. Set it again as in step 4, and deploy.                                                                                                                                             |
| `... is not there`                                                        | `--apply` did not finish. Run it again.                                                                                                                                                                                              |
| `<table> differs`, or `... does not hold what the old database holds now` | Something was written to the old database since `--apply`, or an earlier import is still there. Stop: go back to `off`, then see [Importing again](#importing-again).                                                                |
| `... was written to since it was brought in`                              | The new server wrote by itself. Stop, and go back to `off`.                                                                                                                                                                          |
| `photo <key> is not in the bucket`                                        | Both servers use one bucket, so this photo was missing on the old server too, and nothing is lost by moving. Keep the list. If every line is such a photo, run `--verify --without-photos`, which must say `Everything is the same.` |

To stop here: see [Before step 8](#before-step-8).

## 8. Open the new Gloups

```sh
gh variable set GLOUPS_CUTOVER --body open
```

**Deploy production**, then check, in this order:

1. `curl -s -X POST https://api.gloups.app/meals; echo` says `update_required`.
2. `https://my.gloups.app` in a browser: you are still signed in, and your
   connected assistants are listed.
3. The new build, on your own phone: you are still signed in, today's meals and
   an old photo show, and a meal you log stays after a restart.
4. One connected assistant: ask it what you ate today.
5. Sign out on the web and reload: it asks you to sign in again.

If one of these fails and cannot be explained at once, go back now, while there
is almost nothing to lose: [After step 8](#after-step-8).

Then finish:

- Merge `rebuild/pl-11-privacy`. The merge deploys production, which stays open.
- Give the new build to the testers.
- In RevenueCat, Integrations, Webhooks, open the latest events and send again
  each one that failed during the move.
- Forget the secrets of the move:

  ```sh
  gh secret delete GLOUPS_IMPORT_SECRET
  unset NEON_DATABASE_URL GLOUPS_IMPORT_SECRET
  ```

- Tell the testers that their old app no longer works, and that the new one
  sends the meals that were still waiting in it.

## 9. Afterwards

Keep the old Workers, Hyperdrive and the Neon database for 14 days. Until they
are gone you can go back. Then PL-13 removes this runbook and the import, and
you delete those three by hand.

## Going back

**Never go back by reverting the merge.** The deploy would refuse it, and it is
right to: it would delete the new data. Going back is always the variable.

### Before step 8

Nobody has written anything to the new server, so nothing is lost.

```sh
gh variable set GLOUPS_CUTOVER --body off
```

**Deploy production.** `curl -s -X POST https://api.gloups.app/meals` says `401`
again within a minute. Before you try again another day, read
[Importing again](#importing-again).

### After step 8

Know what it costs before you start:

- What people wrote since step 8 stays in the new server. The old one does not
  have it.
- A meal removed since step 8 shows again on the old server, **without its
  photo**: the new server deleted the file, and there is only one bucket.
- Purchases and renewals since step 8 were told to the new server only. Send
  them again from RevenueCat once the old one answers.
- **Someone who erased their account since step 8 would find it whole again on
  the old server.** They were told it was deleted. So their account is erased
  there too, before the old server answers anyone.

1. Close the new server, so that nobody writes or erases anything while you
   look. Make a new secret if you deleted the last one:

   ```sh
   export GLOUPS_IMPORT_SECRET="$(openssl rand -hex 32)"
   printf %s "$GLOUPS_IMPORT_SECRET" | gh secret set GLOUPS_IMPORT_SECRET
   gh variable set GLOUPS_CUTOVER --body importing
   ```

   **Deploy production**, and wait one minute.

2. List who asked to be erased since step 8:

   ```sh
   read -rs NEON_DATABASE_URL && export NEON_DATABASE_URL   # as in step 3
   bun packages/gloups-server/scripts/import-neon/main.ts --erased > erased.sql
   cat erased.sql
   ```

   It asks the journal of each person the old database knows whether they asked
   to be forgotten. An account that is only missing is not in the list. Expect
   either

   ```
   -- 2027-01-12T20:14:05.120Z: 0 of 7 people asked the new server to forget them.
   -- Nobody has to be erased in the old database.
   ```

   or a statement with their ids:

   ```
   -- 2027-01-12T20:14:05.120Z: 1 of 7 people asked the new server to forget them.
   DELETE FROM users WHERE id IN ('0b8f6a44-9f0e-4d51-8f0b-2f4f0b6f3f11');
   ```

3. Erase them in the old database. Their meals, weights, sessions and assistants
   go with the account. The new server already removed their photos.

   ```sh
   psql "$NEON_DATABASE_URL" --set ON_ERROR_STOP=1 --file erased.sql
   bun packages/gloups-server/scripts/import-neon/main.ts --erased
   rm erased.sql
   ```

   Expect `DELETE 1`, with the number of ids, then `Nobody has to be erased`.
   **Do not go on until it says so.**

4. Send people back to the old server:

   ```sh
   gh variable set GLOUPS_CUTOVER --body off
   ```

   **Deploy production.** `curl` says `401` again.

5. Give the testers the old build again in TestFlight: the new one cannot talk to
   the old server. Tell them that what they wrote since step 8 is not there.

To stop in the middle: before point 4, `gh variable set GLOUPS_CUTOVER --body
open` and a deploy open the new server again. Someone already erased in the old
database asked for it, so nothing is lost by that.

### An account damaged later

D1 can go back to any minute of the last 30 days. This takes back **every**
account, session and connected assistant to that minute. Journals and photos
stay as they are. `cf d1 list` gives the id. Leave out `--dry-run` to do it:

```sh
cf d1 time-travel restore <AccountsDb id> --timestamp 2027-01-12T20:00:00Z --dry-run
```

Accounts made since then are gone, and an account erased since then can be
signed in to again, with nothing in it: erase it again from the app or the web.

## Importing again

`--apply` leaves alone what is already there. So once people have used the old
server after an import, their new days are refused: `--verify` says `does not
hold what the old database holds now`. The new server has to be empty first.

**This deletes everything in the new server**, what people wrote there since
step 8 included. Photos stay: they are in the bucket both servers use. Do it
only while the old server answers (`curl` says `401`), and with
`GLOUPS_CUTOVER` at `off`.

It takes three deploys. The first takes the protection off, which only a deploy
of its own can do. The second removes the new Worker and its two databases. The
third makes them again, empty. Nobody has done this on the real Cloudflare: try
it on `staging` first if there is any time.

```sh
gh variable set GLOUPS_CUTOVER --body off
git switch main && git pull && git switch -c empty-new-server
git apply packages/gloups-server/scripts/import-neon/empty-1.patch
git commit -am "chore: let the new server be emptied"
git push -u origin empty-new-server
gh workflow run deploy.yml --ref empty-new-server -f stage=prod -f action=deploy
sleep 10
gh run watch --exit-status "$(gh run list --workflow deploy.yml --event workflow_dispatch --limit 1 --json databaseId --jq '.[0].databaseId')"
```

When it is green, and not before:

```sh
git apply packages/gloups-server/scripts/import-neon/empty-2.patch
git commit -am "chore: empty the new server"
```

Look at the plan, as in step 2. It must delete `Gloups`, `GloupsMy`,
`AccountsDb`, `LibraryDb`, `AlchemyDomainMigrationEu`, `Gloups.DomainBackfill`
and `Gloups.DomainBackfillRun`, and **nothing else**. If it wants to delete
`GloupsPhotos` or `GloupsCatalog`, stop. Then:

```sh
git push
gh workflow run deploy.yml --ref empty-new-server -f stage=prod -f action=deploy
sleep 10
gh run watch --exit-status "$(gh run list --workflow deploy.yml --event workflow_dispatch --limit 1 --json databaseId --jq '.[0].databaseId')"
```

Last, go back to `main` and **deploy production**. Load the catalogue again as in
step 2, since its database is new too, and begin again at step 3.

```sh
git switch main
git push origin --delete empty-new-server && git branch -D empty-new-server
```

To stop in the middle: **deploy production** from `main`. That puts back whatever
is missing.

## Later: photos that no meal names

Not part of the move. A photo sent for a meal that never came to be stays in the
bucket. Two scripts find and remove those, at any time once the new server is
open.

The list of the photos to keep comes from people's journals, which only the API
reads. It answers for as long as it holds a secret:

```sh
export GLOUPS_OWNER_SECRET="$(openssl rand -hex 32)"
printf %s "$GLOUPS_OWNER_SECRET" | gh secret set GLOUPS_OWNER_SECRET
```

**Deploy production**, then:

```sh
bun packages/gloups-server/scripts/list-named-photos.ts --file named.txt
head -2 named.txt
```

Expect `431 photos of 7 people, in named.txt`. The first line of the file is when
the journals were read, and each other line is a photo that a meal names, or a
plate still being read. It holds the photos from before the move too. If
anything cannot be read, the script fails and writes no file, because a photo
missing from the list would be deleted. Run it again.

Look at what would go. This deletes nothing:

```sh
cf r2 buckets list --cf-r2-jurisdiction eu --name-contains photos
CLOUDFLARE_ACCOUNT_ID=<account id> CLOUDFLARE_API_TOKEN=<token with Workers R2 Storage Write> \
  bun packages/gloups-server/scripts/purge-orphan-photos.ts --bucket <the photos' bucket> --named named.txt
```

It never touches a photo sent in the eight days before the list was made. If its
last line seems right, run the same with `--apply` at the end. Use a list you
have just made. Then close the door again:

```sh
rm named.txt
gh secret delete GLOUPS_OWNER_SECRET && unset GLOUPS_OWNER_SECRET
```

and **deploy production**.
