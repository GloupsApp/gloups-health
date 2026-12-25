import * as Domain from '@alchemy.run/domain';

/** The person has no such cooking session, or it is no longer a proposal. */
export class BatchNotFound extends Domain.Rejection('BatchNotFound', {}, { httpApiStatus: 404 }) {}
