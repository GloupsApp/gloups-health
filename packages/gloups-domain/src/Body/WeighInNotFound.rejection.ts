import * as Domain from '@alchemy.run/domain';

/** There is no reading at that instant. */
export class WeighInNotFound extends Domain.Rejection('WeighInNotFound', {}, { httpApiStatus: 404 }) {}
