import { z } from 'zod';

/** No 0, O, 1 or I: the code is read off one screen and typed on another. Thirty-two signs, five bits each. */
export const RECOVERY_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const RECOVERY_CODE_LENGTH = 12;

/** POST /me/recovery-code: shown once, as ABCD-EFGH-JKLM. */
export const recoveryCodeSchema = z.object({ code: z.string() });

/** POST /auth/recover */
export const recoverSchema = z.object({
  /** As typed: case, spaces and dashes do not matter. */
  code: z
    .string()
    .max(32)
    .transform((typed) => typed.toUpperCase().replace(/[^A-Z0-9]/g, ''))
    .pipe(z.string().length(RECOVERY_CODE_LENGTH)),
  installationId: z.string().min(8).max(128),
});

export type RecoveryCode = z.infer<typeof recoveryCodeSchema>;
export type RecoverInput = z.input<typeof recoverSchema>;
