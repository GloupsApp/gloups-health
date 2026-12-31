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

### Looking at a plan

Only GitHub holds the credentials and the settings of production, so a plan is
made there too. It changes nothing. `<branch>` is the branch to look at:

```sh
gh workflow run deploy.yml --ref <branch> -f stage=prod -f action=plan
sleep 10
run="$(gh run list --workflow deploy.yml --event workflow_dispatch --limit 1 --json databaseId --jq '.[0].databaseId')"
gh run watch --exit-status "$run"
gh run view "$run" --log
```

The plan is near the end, under `Deploy (or plan) with Alchemy`.

### The import

One script does all of it:

```sh
bun packages/gloups-server/scripts/import-neon/main.ts --dry-run   # rehearse on this machine, write nothing
bun packages/gloups-server/scripts/import-neon/main.ts --apply     # copy what is not there yet
bun packages/gloups-server/scripts/import-neon/main.ts --verify    # compare the copy with the old database
bun packages/gloups-server/scripts/import-neon/main.ts --erased    # only for going back: what must not come back
```

It prints names of tables, counts, ids and short digests: never an address, a
weight or a meal. It ends with exit code 0, or with a list of problems and a
last line that says what to do. You can stop it with Ctrl-C and start it again
at any time: it goes on from where it was.

## 1. Check what the move needs

**On this Mac.** Nothing here deploys or destroys: the workflow does, with
GitHub's credentials. This Mac needs only these, and each command must succeed:

```sh
gh auth status
cf auth whoami
command -v bun jq psql openssl
```

**The old server would survive.** That was PL-0, deployed on 24 December 2026:
the old API, its Hyperdrive, its database and the old web are marked as kept.
The plan of step 2 proves it, and says what to do if it is not so.

**The rest:**

- Cloudflare stays on the free plan, for as long as Gloups is small. Its limits
  count for a day, which starts at midnight UTC: 100,000 rows written in Durable
  Objects, and as many in D1. Past them nothing can be saved until the next day.
  So **rehearse and move on different days**, and move only if the rehearsal
  wrote less than half of them (step 4).
- The plan also holds ten D1 databases for the whole account. Each stage has two:
  production and staging take four, which leaves room for three open pull
  requests. Count them, and close the previews that are not needed before the
  merge of step 2 and each deploy of staging:

  ```sh
  cf d1 list
  ```

- Workers Paid lifts all these limits, for a month or for good. A Worker only
  gets its longer CPU time with the next deploy: **after taking it, deploy again**
  every stage that runs.
- The AI has a limit of its own on that plan: 10,000 neurons a day, about 150
  typed meals, which production, staging and the evaluations share. Past it
  nothing breaks. The app says "The free AI was used up" on a plate, in
  the coach and in the plans, meals are still logged by hand, and nobody loses an
  analysis. It does not come back at midnight UTC, whatever Cloudflare's page
  says, but [about 24 hours after the last use](https://github.com/cloudflare/cloudflare-docs/issues/34137):
  a heavy day can leave everyone without AI for up to a day after. Workers Paid
  ends it, and bills what is past the 10,000. Cloudflare's dashboard shows the
  neurons used, under Workers AI, but counts from midnight UTC: it can say 0
  while every call is still refused. Only an answer in the app is proof.
- The token GitHub deploys with may write D1. It got that right on 24 December 2026. To see it: Cloudflare dashboard, your profile, API tokens, the `Gloups
  Alchemy CI` last used by a deploy. Its account policy lists **D1: Edit**.

- These eleven settings exist, or production refuses to deploy: the secrets
  `BETTER_AUTH_SECRET`, `GOOGLE_CLIENT_SECRET`, `APPLE_PRIVATE_KEY`,
  `REVENUECAT_API_KEY` and `REVENUECAT_WEBHOOK_SECRET`, and the variables
  `GOOGLE_CLIENT_IDS`, `APPLE_AUDIENCES`, `APPLE_WEB_SERVICE_ID`, `APPLE_TEAM_ID`,
  `APPLE_KEY_ID` and `REVENUECAT_PROJECT_ID`. The model needs none:
  `GLOUPS_AI_PROVIDER` is written in the workflow. Leave the secret
  `ANTHROPIC_API_KEY` where it is: the old server still asks with it.
- The secrets of the Release app workflow exist too, or it stops before it builds:
  `EXPO_TOKEN`, `SENTRY_AUTH_TOKEN` and, for Android, `GOOGLE_PLAY_KEY`.
- The key in `REVENUECAT_API_KEY` may also read customers (RevenueCat, API keys,
  the permission `customer_information:customers:read`). The server asks it until
  when someone paid who restores a subscription from an account that is gone.

  ```sh
  gh secret list; gh variable list
  ```

- `GLOUPS_CUTOVER` is **not** in that list of variables. If it is there:
  `gh variable delete GLOUPS_CUTOVER`.

To stop here: do nothing. Nothing has changed.

## 2. Put the new server beside the old one

**Hold the merge until the day of step 8 is chosen, and steps 3 to 7 can follow
within days.** From the merge to step 8 the old server runs on, but GitHub can no
longer change it: a deploy of code from before the merge is refused, since it
would delete the new server. Whatever the old server or the old app still needs
goes to `main` before.

First [look at the plan](#looking-at-a-plan) of the branch that is about to be
merged. Expect:

- `GloupsApi`, `GloupsHyperdrive`, `GloupsWeb` and `GloupsDb` as **orphaned**:
  they keep running, and are forgotten.
- **Nothing** as delete or replace. If anything is, **stop** and do not merge.
  If it is one of those four, production does not know yet that it keeps them:
  deploy `main` as it is, before the merge, and look again.

Name the last commit that has the old server and the old app:

```sh
git fetch origin && git tag before-rebuild origin/main && git push origin before-rebuild
```

Then merge the rebuild. The merge deploys production. When it is green, the old
server still answers (`curl` above: `401`), and the new one waits, closed.

Load the food catalogue, which the import does not copy because it has its own
file. **It is far more than the free plan writes in a day.** Each of its 600,000
products writes four rows or more, indexes included, so all of it takes over a
month. The load stops at 50,000 rows a day, about 10,000 products, the most scanned
first. Choose one:

- stay on the free plan, and run the last command below once a day from now to
  step 8, then until it says that the database has the whole file. **Not on the
  day of the rehearsal, nor on that of the move**: they need the same allowance.
  Until it ends, a search by name only finds what was loaded. A barcode is still
  found, since Open Food Facts answers for the others;
- or take Workers Paid first, and load all of it at once with `--rows 10000000`.

`LibraryDb` is in the list that the first command prints: copy its id.

```sh
cf d1 list
bun packages/gloups-server/scripts/catalogue/build.ts
CLOUDFLARE_ACCOUNT_ID=<account id> CLOUDFLARE_API_TOKEN=<token with D1 Write> \
  bun packages/gloups-server/scripts/catalogue/load.ts --database <LibraryDb id> --file .catalog/catalog-fr.sqlite.gz
```

Expect a last line such as `50212 rows written, which is enough for today`, and
once all of it is there, `612345 products loaded: the database has the whole file`.
You can stop it with Ctrl-C: it goes on from where it was. If D1 refuses with a
message about its daily limit, nothing answers from D1 until midnight UTC, sign-in
included: wait for the next day.

To stop here: do nothing. The new server is closed, and nobody reaches it. The
old one can stay as it is for as long as you like, with the two limits below.

### Until step 8: no new secrets

**Do not change any of the eleven settings of step 1.** A deploy gives a new value to
the new server only, and the old one keeps what it had. With a new
`REVENUECAT_WEBHOOK_SECRET`, the store would also sign with it at once, and the
old server would refuse every purchase and renewal. A new `BETTER_AUTH_SECRET`
would sign everyone out in step 8.

If one has leaked and must change, give it to the old server first. In the
Cloudflare dashboard, Workers & Pages, open the Worker whose domain is
`api.gloups.app`, then Settings, Variables and Secrets. Edit the one with the same
name, type the bare value, and Deploy. Then change it in GitHub and **deploy
production**, within the hour: the store sends again what was refused in between.

### Until step 8: a fault in the old server

Open its Worker in the dashboard, Workers & Pages: the one whose domain is
`api.gloups.app`, or `my.gloups.app` for the web.

- It came with a recent deploy: Deployments, the three dots of the version before,
  Rollback. If a secret was changed since that version, look at it again after.
  It cannot go back past 24 December 2026, when `CallCounter` was added.
- It needs new code, in the API: work it out and test it on a branch from
  `before-rebuild`. Then make the same change by hand with Edit code, and Deploy.
  What is there is the built code, with the names of the source still in it. Its
  secrets, its database and its address stay as they are. Nobody has done this
  yet.
- It needs new code, in the web: its pages are built files that cannot be edited
  there. Roll back, or go on to step 8.

**Do not run the Release app workflow on `main` until step 8.** It would give the
testers the new app, and its server is closed. The old app is released from
`before-rebuild`:

```sh
gh workflow run release-app.yml --ref before-rebuild -f platform=ios
```

A tag does not change, so a repair of the old app is released from a branch made
from it. Commit the repair there, then pass that branch to `--ref`:

```sh
git switch -c old-app-repair before-rebuild
# make the repair and commit it
git push -u origin old-app-repair
gh workflow run release-app.yml --ref old-app-repair -f platform=ios
```

Step 8 hands out the latest build there is: after an old one, upload the new one
of step 5 again.

## 3. Rehearse on this machine

Neon has one project `GloupsDb` for production and one for each preview, with the
same name. This says which host is production's, on the line with `-prod-`:

```sh
CLOUDFLARE_ACCOUNT_ID=<account id> cf hyperdrive list | jq -r '.[] | [.name, .origin.host] | @tsv'
```

Open the project whose Connect shows that host, turn **Connection pooling off**,
and copy the address. This keeps it out of the shell's history. Paste it, then
press Enter:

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
| `users is empty`                                     | This is the database of a preview. Take the address of production's, as above.                                               |
| `users <id> has no email address`                    | Nobody can sign in to it, so it is an account from before sign-in existed. Delete it: `DELETE FROM users WHERE id = '<id>';` |
| `<table> <row> of <id> does not fit the new journal` | Look at that row. Correct it or delete it. If many rows of one table are listed, stop: the import has to learn them.         |
| `the export of <id> differs in <part>`               | Something of this person would change. Stop: the import has to be corrected.                                                 |
| `... is a table nobody decided about`                | Something was added to the old server since the import was written. Stop: the import has to learn it.                        |

Run it again after each correction. A second run can name other rows: some
problems only show once the first ones are gone.

To stop here: `unset NEON_DATABASE_URL`. Nothing has changed.

## 4. Rehearse on Cloudflare

The same move, with the real data, on a copy of the new server that exists for
an hour. It ends with that copy destroyed, by the same workflow. After its
`--apply`, read the rows written that day in the dashboard (Durable Objects, and
D1): more than 50,000 in either is too close to the free plan's limit for the day
of the move. Then take Workers Paid for that month and deploy again, or stop here. **Before any
real data goes there**, see that it can be: deploy the copy, destroy it, and
deploy it again, with the three commands below, in that order.

Make the import's secret first. Keep this terminal open until step 8:

```sh
export GLOUPS_IMPORT_SECRET="$(openssl rand -hex 32)"
printf %s "$GLOUPS_IMPORT_SECRET" | gh secret set GLOUPS_IMPORT_SECRET
```

Deploy the stage `staging`, importing:

```sh
gh workflow run deploy.yml --ref main -f stage=staging -f action=deploy -f cutover=importing
sleep 10
run="$(gh run list --workflow deploy.yml --event workflow_dispatch --limit 1 --json databaseId --jq '.[0].databaseId')"
gh run watch --exit-status "$run"
export STAGING_API="$(gh run view "$run" --log | grep -o 'GLOUPS_TEST_API=https://[^ ]*' | tail -1 | cut -d= -f2)"
export STAGING_WEB="$(gh run view "$run" --log | grep -o 'GLOUPS_TEST_WEB=https://[^ ]*' | tail -1 | cut -d= -f2)"
echo "$STAGING_API $STAGING_WEB"
```

Destroy it:

```sh
gh workflow run deploy.yml --ref main -f stage=staging -f action=destroy
sleep 10
gh run watch --exit-status "$(gh run list --workflow deploy.yml --event workflow_dispatch --limit 1 --json databaseId --jq '.[0].databaseId')"
```

Then the first command again.

Expect two `workers.dev` addresses.

**Now, before the copy is made**, take a session of the old server: the copy
only knows those that existed when it was made. Sign in on
`https://my.gloups.app`, even if you have to sign out first. Open the browser's
developer tools, then Application, Cookies, and copy the value of
`__Secure-better-auth.session_token`. Do not sign out there until the end of this
step. Paste it here and press Enter:

```sh
read -rs OLD_SESSION
curl -s -H "Authorization: Bearer $OLD_SESSION" https://api.gloups.app/api/auth/get-session | jq .user.id
```

Expect your id, from the old server. If it says `null`, the value was not copied
whole: do it again.

Copy, then compare. The bucket of `staging` holds no photo, so the comparison
leaves them out:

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

Check three things.

1. Open `$STAGING_WEB` in a browser and sign in **with an email address and a
   password**. Apple and Google only know production's address, so they fail
   here. You should see your account. Then sign out and in again about ten times
   in ten minutes: each password takes 55 to 70 ms of CPU, every time, where the
   free plan gives 10 and only lets a Worker go past it now and then.
2. The session of the old server, taken before the copy, still works. **This one
   matters most**: if it did not, every phone would sign itself out and drop its
   waiting meals.

   ```sh
   curl -s -H "Authorization: Bearer $OLD_SESSION" "$STAGING_API/api/auth/get-session" | jq .user.id
   unset OLD_SESSION
   ```

   Expect your id, as before. If it says `null`, **stop**: this cutover does not go on.
   A session made after the copy always says `null`, and proves nothing: if you
   signed in again since, begin this step again.

3. Connect an agent to `$STAGING_API/mcp` and ask it for your day, several times
   over ten minutes. Then open the Worker of `staging` in the dashboard, and its
   metrics. The first call of an agent takes about 20 ms of CPU more than the
   others, where the free plan gives 10, and nobody has seen yet whether
   Cloudflare lets it through. Expect no "Exceeded CPU limit", neither from the
   agent, nor from the passwords of point 1, nor from the `--apply` above. If there
   are some, people will be refused now and then, with error 1102. Take Workers
   Paid, then **deploy again**: a version from before it keeps the old limit.

The copy asks the real AI, from the allowance production will share: a meal or a
question tried here can be missing there for up to a day. Try few, and none on the
day before the move.

Destroy the copy the same day, since it holds real data:

```sh
gh workflow run deploy.yml --ref main -f stage=staging -f action=destroy
sleep 10
gh run watch --exit-status "$(gh run list --workflow deploy.yml --event workflow_dispatch --limit 1 --json databaseId --jq '.[0].databaseId')"
curl -s -o /dev/null -w '%{http_code}\n' "$STAGING_API/healthz"
```

Expect a green tick, then anything but `200`: nobody answers there any more. If
the destroy ends in red, run it again until it does not.

To stop here: destroy the copy. Production never noticed.

## 5. Get the phones ready

- **Choose the day of step 8 first, and write it down everywhere.** The new
  privacy policy is published that day, and from that day the app tells whoever
  agreed to an earlier one. The day is compiled into the app, so it comes before the build:

  - on `main`, `POLICY` in
    `packages/gloups-mobile/src/session/services/policy-notice.ts`;
  - on the branch `rebuild/pl-11-privacy`, once `main` is merged into it,
    `PUBLISHED` in `packages/gloups-front/src/data/legal.ts`. All four pages take
    it from there.

  `bun run nx run @gloups/mobile:test test/session/policy-day.test.ts` fails on
  that branch as long as the two differ. **If step 8 slips to another day,
  change both and make a new build**: with an older date in the app, whoever
  agreed in between is never told.

- Upload the new build to TestFlight, but **do not give it to the testers yet**.
  It only knows the new server. In App Store Connect, turn off automatic
  distribution for the group `Gloups health checks`, then:

  ```sh
  (cd packages/gloups-mobile && bun run upload:ios)
  ```

  Not `release:ios`, nor the Release app workflow: they also give the build to the
  group. On Android,
  `bun run release:android` only leaves a draft in Play, to publish in step 8.

- See that the command which gives it to them will work. It only reads:

  ```sh
  (cd packages/gloups-mobile && fastlane ios check)
  ```

- Ask the testers to open the app they have once, with a connection, and to wait
  a minute, so that the meals waiting in it are sent.
- Tell them when Gloups will be closed, and for how long.
- Have the pull request of `rebuild/pl-11-privacy` ready to merge, green. It must
  say who runs the AI on the new server, which is Cloudflare with Gemma, while the
  old one asks Claude until step 8. This finds what still names the old one:

  ```sh
  git fetch origin
  git grep -n Anthropic origin/rebuild/pl-11-privacy -- packages/gloups-front/src
  ```

  Expect nothing. A line there is a page that would be wrong: do not merge it.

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

- Merge `rebuild/pl-11-privacy`, squashed into one commit. The merge deploys
  production, which stays open. Its day is today's, and the one in the build you
  are about to hand out: if not, see step 5. From then on
  `https://gloups.app/privacy` names Cloudflare and Gemma, and not Anthropic. If it
  does not, correct it the same day.
- Give the new build to the testers: the group `Gloups health checks` gets the
  latest one that was uploaded. On Android, publish the draft in Play.

  ```sh
  (cd packages/gloups-mobile && fastlane ios hand_out)
  ```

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

**Never go back by reverting the merge of the rebuild** (step 2). The deploy
would refuse it, and it is right to: it would delete the new data. Going back is
always the variable. The privacy pages (step 8) are another merge, and that one
is reverted, below.

### Before step 8

Nobody has written anything to the new server, so nothing is lost. But it holds
a full copy of everyone's data once step 7 has begun, and nobody can erase
theirs there while the old server answers.

```sh
gh variable set GLOUPS_CUTOVER --body off
```

**Deploy production.** `curl -s -X POST https://api.gloups.app/meals` says `401`
again within a minute.

If step 7 had begun, **empty the new server within 7 days**, as
[Importing again](#importing-again) says, or the same day if someone erases their
account on the old server in the meantime: they were told it was deleted. It has
to be empty before you try again anyway.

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
- **An assistant sent away since step 8, or a phone signed out, would be let in
  again.** The old database still has their permission and their session. Those are
  deleted there too, at the same point.
- The privacy and deletion pages describe the new server. They are taken back.
  Whoever was already told of the new policy is not told again when you move for
  good, unless its day is a new one.
- The new server keeps its copy of everyone's data, with what they wrote since
  step 8. Empty it within 7 days, as [Importing again](#importing-again) says.

1. Close the new server, so that nobody writes or erases anything while you
   look. Make a new secret if you deleted the last one:

   ```sh
   export GLOUPS_IMPORT_SECRET="$(openssl rand -hex 32)"
   printf %s "$GLOUPS_IMPORT_SECRET" | gh secret set GLOUPS_IMPORT_SECRET
   gh variable set GLOUPS_CUTOVER --body importing
   ```

   **Deploy production**, and wait one minute.

2. List who asked to be erased since step 8, and what was closed:

   ```sh
   read -rs NEON_DATABASE_URL && export NEON_DATABASE_URL   # as in step 3
   bun packages/gloups-server/scripts/import-neon/main.ts --erased > erased.sql
   cat erased.sql
   ```

   It asks the journal of each person the old database knows whether they asked
   to be forgotten. An account that is only missing is not in the list. It also
   looks for each session, and each permission of an assistant, that the new
   server no longer has. Expect either

   ```
   -- 2027-01-12T20:14:05.120Z: 0 of 7 people asked the new server to forget them.
   -- 0 sign-ins and permissions of assistants ended there.
   -- Nothing has to be erased in the old database.
   ```

   or one statement for each table, with ids:

   ```
   -- 2027-01-12T20:14:05.120Z: 1 of 7 people asked the new server to forget them.
   -- 1 sign-in or permission of an assistant ended there.
   DELETE FROM users WHERE id IN ('0b8f6a44-9f0e-4d51-8f0b-2f4f0b6f3f11');
   DELETE FROM session WHERE id IN ('mZ0c3q9sYp');
   ```

3. Erase them in the old database. Someone's meals, weights, sessions and
   assistants go with their account. The new server already removed their photos.

   ```sh
   psql "$NEON_DATABASE_URL" --set ON_ERROR_STOP=1 --file erased.sql
   bun packages/gloups-server/scripts/import-neon/main.ts --erased
   rm erased.sql
   ```

   Expect a `DELETE` for each statement, then `Nothing has to be erased`. The
   number of a later one can be lower than its ids: some went with an account.
   **Do not go on until it says so.**

4. Send people back to the old server:

   ```sh
   gh variable set GLOUPS_CUTOVER --body off
   ```

   **Deploy production.** `curl` says `401` again.

5. If `rebuild/pl-11-privacy` was merged, revert that one commit, so that the
   pages describe the server that answers. It holds only those pages and the test
   of their day. Find it and revert it on a branch, then merge that:

   ```sh
   git switch main && git pull
   git log --oneline -5 -- packages/gloups-front/src/data/privacy.ts
   git switch -c old-privacy-pages && git revert <that commit>
   git push -u origin old-privacy-pages && gh pr create --fill
   ```

   The merge deploys production, which stays `off`.

6. Give the testers the old build again in TestFlight: the new one cannot talk to
   the old server. Tell them that what they wrote since step 8 is not there.

To stop in the middle: before point 4, `gh variable set GLOUPS_CUTOVER --body
open` and a deploy open the new server again. Someone already erased in the old
database asked for it, so nothing is lost by that.

### An account damaged later

D1 can go back to any minute of the last 7 days on the free plan. This takes back **every**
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
git push
```

That push deploys nothing. [Look at the plan](#looking-at-a-plan) of
`empty-new-server`. It must delete `Gloups`, `GloupsMy`, `AccountsDb`,
`LibraryDb`, `AlchemyDomainMigrationEu`, `Gloups.DomainBackfill`,
`Gloups.DomainBackfillRun` and the action `BetterAuthMigrate`, and **nothing
else**. If it wants to delete `GloupsPhotos` or `GloupsCatalog`, stop. Then:

```sh
gh workflow run deploy.yml --ref empty-new-server -f stage=prod -f action=deploy
sleep 10
gh run watch --exit-status "$(gh run list --workflow deploy.yml --event workflow_dispatch --limit 1 --json databaseId --jq '.[0].databaseId')"
```

Last, go back to `main` and **deploy production**. Load the catalogue again as in
step 2, since its database is new too, a day at a time on the free plan, and begin
again at step 3.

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
