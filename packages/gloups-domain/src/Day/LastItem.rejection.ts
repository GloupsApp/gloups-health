import * as Domain from '@alchemy.run/domain';

/** It would leave the meal with no food: a meal keeps at least one. */
export class LastItem extends Domain.Rejection('LastItem', {}, { httpApiStatus: 409 }) {}
