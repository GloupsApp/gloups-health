import * as Domain from '@alchemy.run/domain';

/** The day has no such meal. */
export class MealNotFound extends Domain.Rejection('MealNotFound', {}, { httpApiStatus: 404 }) {}
