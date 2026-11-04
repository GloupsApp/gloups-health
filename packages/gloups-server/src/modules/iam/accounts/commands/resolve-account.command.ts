import type { AdmittedAccount } from "@accounts/admitted-account";
import { Command } from "@nestjs/cqrs";

export class ResolveAccountCommand extends Command<AdmittedAccount> {
  readonly proof: string;
  constructor(proof: string) {
    super();
    this.proof = proof;
  }
}
