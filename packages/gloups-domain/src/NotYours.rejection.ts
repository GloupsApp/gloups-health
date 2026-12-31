import * as Domain from '@alchemy.run/domain';

/** This belongs to someone else. */
export class NotYours extends Domain.Rejection('NotYours', {}, { httpApiStatus: 403 }) {}
