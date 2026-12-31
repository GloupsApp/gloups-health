import * as DomainEffectUI from '@alchemy.run/domain/EffectUI';
import { GloupsApi } from '@gloups/domain/GloupsApi.api';

/** Every command and view of the Api, as Effect UI services. What waits for a network goes through `Outbox`. */
export const GloupsUI = DomainEffectUI.make(GloupsApi);
