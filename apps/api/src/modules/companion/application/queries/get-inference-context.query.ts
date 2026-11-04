import type { AccountOwner } from "@accounts/public";
import type { HealthDay } from "@companion/domain/apple-health-movement";
import type { InferenceContext } from "@companion/domain/inference-context";
import { Query } from "@nestjs/cqrs";

export class GetInferenceContextQuery extends Query<InferenceContext> {
  readonly owner: AccountOwner;
  readonly selection: HealthDay;
  readonly appleHealthEnabled: boolean;

  constructor(
    owner: AccountOwner,
    selection: HealthDay,
    appleHealthEnabled: boolean
  ) {
    super();
    this.owner = owner;
    this.selection = selection;
    this.appleHealthEnabled = appleHealthEnabled;
  }
}
