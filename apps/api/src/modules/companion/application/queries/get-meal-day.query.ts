import type { AccountOwner } from "@accounts/public";
import type { CompanionSettings } from "@companion/domain/companion";
import type { MealDay } from "@companion/domain/meal";
import { Query } from "@nestjs/cqrs";

export class GetMealDayQuery extends Query<{
  readonly mealDay: MealDay;
  readonly settings: CompanionSettings;
}> {
  readonly owner: AccountOwner;
  readonly date: string;

  constructor(owner: AccountOwner, date: string) {
    super();
    this.owner = owner;
    this.date = date;
  }
}
