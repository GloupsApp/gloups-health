import { Digest } from 'effect/crypto';

const utf8 = new TextEncoder();

/** The SHA-256 digest of a text. */
export const sha256 = (text: string) => Digest.Digest.use(({ digest }) => digest(Digest.sha256, utf8.encode(text)));
