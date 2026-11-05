import * as Schema from 'effect/Schema';
import * as SchemaTransformation from 'effect/SchemaTransformation';
import { text, maxText } from './schema';

/** No 0, O, 1 or I: the code is read off one screen and typed on another. Thirty-two signs, five bits each. */
export const RECOVERY_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const RECOVERY_CODE_LENGTH = 12;

/** POST /me/recovery-code: shown once, as ABCD-EFGH-JKLM. */
export const recoveryCodeSchema = Schema.Struct({ code: Schema.String });

/** POST /auth/recover */
export const recoverSchema = Schema.Struct({
  /** As typed: case, spaces and dashes do not matter. */
  code: maxText(32).pipe(
    Schema.decodeTo(
      text(RECOVERY_CODE_LENGTH, RECOVERY_CODE_LENGTH),
      SchemaTransformation.transform({
        decode: (typed) => typed.toUpperCase().replace(/[^A-Z0-9]/g, ''),
        encode: (code) => code,
      }),
    ),
  ),
  installationId: text(8, 128),
});

export type RecoveryCode = typeof recoveryCodeSchema.Type;
export type RecoverInput = typeof recoverSchema.Encoded;
