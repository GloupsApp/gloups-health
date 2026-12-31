import * as Domain from '@alchemy.run/domain';

/** The coach is still answering the question before. */
export class TurnOpen extends Domain.Rejection('TurnOpen', {}, { httpApiStatus: 409 }) {}
