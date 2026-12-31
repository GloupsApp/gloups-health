import * as Domain from '@alchemy.run/domain';

/** The meal has no such food. */
export class ItemNotFound extends Domain.Rejection('ItemNotFound', {}, { httpApiStatus: 404 }) {}
