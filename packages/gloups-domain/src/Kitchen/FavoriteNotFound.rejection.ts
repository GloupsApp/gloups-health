import * as Domain from '@alchemy.run/domain';

/** Nothing is pinned under that name. */
export class FavoriteNotFound extends Domain.Rejection('FavoriteNotFound', {}, { httpApiStatus: 404 }) {}
