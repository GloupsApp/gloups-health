import * as Cloudflare from '@alchemy.run/cloudflare';
import { AccountDirectory } from '@gloups/domain/AccountDirectory.external';
import { Array as Arr, Effect, Layer } from 'effect';
import { AccountsDb } from './AccountsDb.ts';

/** Who has an account, read from the tables Better Auth writes. */
export const AccountDirectoryLive = AccountDirectory.toLayer(
  Effect.gen(function* () {
    const db = yield* Cloudflare.D1.QueryDatabase(AccountsDb);
    const email = Effect.fn(function* ({ person }: { readonly person: string }) {
      return yield* db.prepare('SELECT email FROM "user" WHERE id = ?').bind(person).first<string>('email');
    });
    return {
      email,
      exists: (who) => Effect.map(email(who), (address) => address !== null),
      signInWays: ({ person }) =>
        db
          .prepare('SELECT "providerId" FROM account WHERE "userId" = ? ORDER BY "createdAt"')
          .bind(person)
          .all<{ readonly providerId: string }>()
          .pipe(Effect.map(({ results }) => Arr.map(results, ({ providerId }) => providerId))),
      // Sessions, sign-in methods, consents and tokens refer to the account, and go with it.
      remove: ({ person }) => db.prepare('DELETE FROM "user" WHERE id = ?').bind(person).run().pipe(Effect.asVoid),
    };
  }),
).pipe(Layer.provide(Cloudflare.D1.QueryDatabaseBinding));
