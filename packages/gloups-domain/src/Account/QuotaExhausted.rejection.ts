import * as Domain from '@alchemy.run/domain';

import { Instant } from '../rules/calendar.ts';

/** The free plan has nothing left for this until then. */
export class QuotaExhausted extends Domain.Rejection(
  'QuotaExhausted',
  { resetsAt: Instant },
  { httpApiStatus: 403 },
) {}
