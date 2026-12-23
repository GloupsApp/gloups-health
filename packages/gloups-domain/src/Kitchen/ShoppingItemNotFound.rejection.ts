import * as Domain from '@alchemy.run/domain';

/** The list has no such line. */
export class ShoppingItemNotFound extends Domain.Rejection('ShoppingItemNotFound', {}, { httpApiStatus: 404 }) {}
