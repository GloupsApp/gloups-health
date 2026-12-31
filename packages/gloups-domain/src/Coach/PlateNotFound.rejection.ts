import * as Domain from '@alchemy.run/domain';

/** This answer holds no plate. */
export class PlateNotFound extends Domain.Rejection('PlateNotFound', {}, { httpApiStatus: 404 }) {}
