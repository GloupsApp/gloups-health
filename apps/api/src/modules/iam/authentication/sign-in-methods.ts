export interface ProviderRevocation {
  readonly disabled: boolean;
  readonly revokedAt: Date;
}

export const isProviderAccessAllowed = (
  proofIssuedAtSeconds: number,
  revocation?: ProviderRevocation
): boolean =>
  !revocation ||
  (!revocation.disabled &&
    proofIssuedAtSeconds > Math.floor(revocation.revokedAt.getTime() / 1000));

export interface SignInMethodState {
  readonly id: string;
  readonly providerId: string;
  readonly hasPassword: boolean;
  readonly renewedAt: Date;
  readonly revocation?: ProviderRevocation | undefined;
}

export interface SignInMethod {
  readonly id: string;
  readonly providerId: string;
  readonly available: boolean;
}

export type UnlinkFailure = "method-not-found" | "last-available-method";

/** A person's linked methods must retain at least one available way to sign in. */
export class SignInMethods {
  private readonly methods: readonly SignInMethod[];

  constructor(states: readonly SignInMethodState[]) {
    this.methods = Object.freeze(
      states.map((state) =>
        Object.freeze({
          available:
            state.providerId === "credential"
              ? state.hasPassword
              : ["apple", "google"].includes(state.providerId) &&
                // Provider revocation times have whole-second precision.
                isProviderAccessAllowed(
                  Math.floor(state.renewedAt.getTime() / 1000),
                  state.revocation
                ),
          id: state.id,
          providerId: state.providerId,
        })
      )
    );
  }

  list(): readonly SignInMethod[] {
    return this.methods;
  }

  unlinkFailure(id: string): UnlinkFailure | null {
    if (!this.methods.some((method) => method.id === id)) {
      return "method-not-found";
    }

    return this.methods.some((method) => method.id !== id && method.available)
      ? null
      : "last-available-method";
  }
}
