export interface VerifiedIdentity {
  readonly id: string;
  readonly email: string;
  readonly name: string;
  readonly emailVerified: boolean;
}

export abstract class IdentitySessionReader {
  abstract inspect(proof: string): Promise<VerifiedIdentity | null>;
}
