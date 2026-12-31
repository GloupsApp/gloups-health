import * as Domain from '@alchemy.run/domain';

/** The turn is over, or a later run took it: what this one still says or does is ignored. */
export class TurnClosed extends Domain.Rejection('TurnClosed') {}
