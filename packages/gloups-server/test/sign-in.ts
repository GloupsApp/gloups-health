import { request } from './http';

export const SYNTHETIC_PASSWORD = 'synthetic-password-1';

/** The synthetic address a label signs in with. Better Auth keeps addresses in lower case. */
export function emailFor(label: string) {
  return `${label}@example.test`.toLowerCase();
}

/**
 * A synthetic person, signed up on first sight and signed in after, so a label
 * names the same account every time. The token is what the app sends as a
 * bearer: the signed one Better Auth puts in `set-auth-token`.
 */
export async function signInAs(url: string, label: string, password = SYNTHETIC_PASSWORD) {
  const email = emailFor(label);
  let response = await request(url).post('/api/auth/sign-up/email').send({ email, password, name: '' });
  if (response.status === 422) {
    response = await request(url).post('/api/auth/sign-in/email').send({ email, password });
  }
  const accessToken = response.headers['set-auth-token'];
  if (response.status !== 200 || accessToken === undefined) {
    throw new Error(`sign-in as ${label} failed with ${response.status}: ${response.text.slice(0, 300)}`);
  }
  return { status: response.status, body: { accessToken, userId: response.body.user.id as string } };
}
