import { beforeEach, describe, expect, it } from 'bun:test';
import { Effect, Layer } from 'effect';
import {
  AccountGone,
  InstallationInUse,
  InvalidAccessToken,
  InvalidRecoveryCode,
  InvalidRefreshToken,
} from '../domain/errors';
import type { RecoveryCandidate } from '../domain/auth';
import { Accounts } from './accounts';
import { Auth } from './auth';
import { Credentials } from './credentials';

let owner: string | undefined;
let spendable: boolean;
let candidates: RecoveryCandidate[];
let history: boolean;
let saved: boolean;
let calls: string[];
let stored: { hash: string; expiresAt: Date }[];
let transactions: number;

const note = (name: string) =>
  Effect.sync(() => {
    calls.push(name);
  });

const memory = Layer.merge(
  Layer.succeed(
    Accounts,
    Accounts.of({
      transact: (effect) =>
        Effect.suspend(() => {
          transactions += 1;
          return effect;
        }),
      forInstallation: () => Effect.succeed('user-1'),
      storeRefreshToken: (_, hash, expiresAt) =>
        Effect.sync(() => {
          stored.push({ hash, expiresAt });
        }),
      lockByRefreshToken: () => note('lock').pipe(Effect.andThen(Effect.sync(() => owner))),
      spendRefreshToken: () => note('spend').pipe(Effect.andThen(Effect.sync(() => spendable))),
      revokeRefreshTokens: () => note('revoke'),
      setRecoveryCode: () => Effect.sync(() => saved),
      lockForRecovery: () => Effect.sync(() => candidates),
      hasHistory: () => Effect.sync(() => history),
      remove: (id) => note(`remove ${id}`),
      moveTo: (id) => note(`move ${id}`),
      exists: () => Effect.succeed(true),
    }),
  ),
  Layer.succeed(
    Credentials,
    Credentials.of({
      hash: (secret) => Effect.succeed(`hash:${secret}`),
      signAccessToken: (userId) => Effect.succeed(`access:${userId}`),
      verifyAccessToken: (token) => Effect.succeed(token === 'good' ? 'user-1' : null),
      newRefreshToken: Effect.succeed('refresh'),
      newRecoveryCode: Effect.succeed('ABCDEFGH'),
    }),
  ),
);

const run = <A, E>(use: (auth: Auth['Service']) => Effect.Effect<A, E>) =>
  Effect.runPromise(
    Effect.service(Auth).pipe(
      Effect.flatMap(use),
      Effect.provide(Auth.layer({ refreshTtlDays: 60 }).pipe(Layer.provide(memory))),
    ),
  );

beforeEach(() => {
  owner = 'user-1';
  spendable = true;
  candidates = [];
  history = false;
  saved = true;
  calls = [];
  stored = [];
  transactions = 0;
});

describe('Auth tokens', () => {
  it('stores only the hash of a refresh token, for its lifetime', async () => {
    const before = Date.now();
    const tokens = await run((auth) => auth.signInAnonymously('phone'));

    expect(tokens).toEqual({ accessToken: 'access:user-1', refreshToken: 'refresh', userId: 'user-1' });
    expect(stored[0]?.hash).toBe('hash:refresh');
    expect(stored[0]?.expiresAt.getTime()).toBeGreaterThanOrEqual(before + 60 * 86_400_000);
  });

  it('locks the account before spending the token, in one transaction', async () => {
    await run((auth) => auth.rotate('token'));

    expect(calls).toEqual(['lock', 'spend']);
    expect(transactions).toBe(1);
    expect(stored).toHaveLength(1);
  });

  it('refuses a token nobody holds', async () => {
    owner = undefined;
    const error = await run((auth) => Effect.flip(auth.rotate('token')));

    expect(error).toBeInstanceOf(InvalidRefreshToken);
    expect(stored).toEqual([]);
  });

  it('refuses a token already spent or expired, issuing nothing', async () => {
    spendable = false;
    const error = await run((auth) => Effect.flip(auth.rotate('token')));

    expect(error).toBeInstanceOf(InvalidRefreshToken);
    expect(stored).toEqual([]);
  });

  it('refuses an access token that proves nothing', async () => {
    expect(await run((auth) => auth.verifyAccessToken('good'))).toBe('user-1');
    expect(await run((auth) => Effect.flip(auth.verifyAccessToken('bad')))).toBeInstanceOf(InvalidAccessToken);
  });
});

describe('Auth recovery', () => {
  const ownerRow = { id: 'owner', installationId: 'old', recoveryCodeHash: 'hash:CODE' };
  const hereRow = { id: 'here', installationId: 'phone', recoveryCodeHash: null };

  it('formats a new code, and fails for an account that is gone', async () => {
    expect(await run((auth) => auth.createRecoveryCode('user-1'))).toBe('ABCD-EFGH');

    saved = false;
    expect(await run((auth) => Effect.flip(auth.createRecoveryCode('user-1')))).toBeInstanceOf(AccountGone);
  });

  it('refuses a code nobody holds', async () => {
    candidates = [hereRow];
    const error = await run((auth) => Effect.flip(auth.recover('CODE', 'phone')));

    expect(error).toBeInstanceOf(InvalidRecoveryCode);
    expect(calls).toEqual([]);
  });

  it('moves the account and revokes its old tokens before issuing new ones', async () => {
    candidates = [ownerRow];
    const tokens = await run((auth) => auth.recover('CODE', 'phone'));

    expect(tokens.userId).toBe('owner');
    expect(calls).toEqual(['move owner', 'revoke']);
    expect(stored).toHaveLength(1);
  });

  it('removes an empty account already on this phone', async () => {
    candidates = [ownerRow, hereRow];
    await run((auth) => auth.recover('CODE', 'phone'));

    expect(calls).toEqual(['remove here', 'move owner', 'revoke']);
  });

  it('never destroys a phone that holds a history of its own', async () => {
    candidates = [ownerRow, hereRow];
    history = true;
    const error = await run((auth) => Effect.flip(auth.recover('CODE', 'phone')));

    expect(error).toBeInstanceOf(InstallationInUse);
    expect(calls).toEqual([]);
    expect(stored).toEqual([]);
  });
});
