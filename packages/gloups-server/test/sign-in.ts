import { Effect, Function, String as Str } from 'effect';
import { request } from './http';

export const SYNTHETIC_PASSWORD = 'synthetic-password-1';

/** The synthetic address a label signs in with. Better Auth keeps addresses in lower case. */
export function emailFor(label: string) {
  return Str.toLowerCase(`${label}@example.test`);
}

export interface SignIn {
  readonly status: number;
  readonly body: { accessToken: string; userId: string };
}

const signInEffect = Effect.fnUntraced(function* (url: string, label: string, password: string) {
  const email = emailFor(label);
  let response = yield* request(url).post('/api/auth/sign-up/email').send({ email, password, name: '' });
  if (response.status === 422) {
    response = yield* request(url).post('/api/auth/sign-in/email').send({ email, password });
  }
  const accessToken = response.headers['set-auth-token'];
  if (response.status !== 200 || accessToken === undefined) {
    return yield* Effect.die(
      new Error(`sign-in as ${label} failed with ${response.status}: ${Str.slice(response.text, 0, 300)}`),
    );
  }
  return { status: response.status, body: { accessToken, userId: response.body.user.id as string } } satisfies SignIn;
});

/** The API's address comes first, unless it is piped in; a label is never a URL. */
const isDataFirst = (args: IArguments) => args.length >= 2 && URL.canParse(args[0]);

/**
 * A synthetic person, signed up on first sight and signed in after, so a label
 * names the same account every time. The token is what the app sends as a
 * bearer: the signed one Better Auth puts in `set-auth-token`. For a test
 * written with `Effect.gen`.
 */
export const signIn: {
  (url: string, label: string, password?: string): Effect.Effect<SignIn>;
  (label: string, password?: string): (url: string) => Effect.Effect<SignIn>;
} = Function.dual(isDataFirst, (url: string, label: string, password: string = SYNTHETIC_PASSWORD) =>
  signInEffect(url, label, password),
);

/** {@link signIn}, as a promise. */
export const signInAs: {
  (url: string, label: string, password?: string): Promise<SignIn>;
  (label: string, password?: string): (url: string) => Promise<SignIn>;
} = Function.dual(isDataFirst, (url: string, label: string, password: string = SYNTHETIC_PASSWORD) =>
  Effect.runPromise(signInEffect(url, label, password)),
);
