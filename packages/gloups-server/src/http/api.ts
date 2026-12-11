import { Config, Effect } from 'effect';
import { HttpApi, OpenApi } from 'effect/http-api';
import { agentsApi } from '../account/http/agents.api';
import { billingApi } from '../account/http/billing.api';
import { profileApi } from '../account/http/profile.api';
import { catalogApi } from '../catalog/http/catalog.api';
import { coachApi } from '../coaching/http/coach.api';
import { analysisApi } from '../logging/http/analysis.api';
import { daysApi } from '../logging/http/days.api';
import { favoritesApi } from '../logging/http/favorites.api';
import { mealsApi } from '../logging/http/meals.api';
import { batchApi } from '../planning/http/batch.api';
import { ideasApi } from '../planning/http/ideas.api';
import { plannedApi } from '../planning/http/planning.api';
import { shoppingApi } from '../planning/http/shopping.api';
import { weekApi } from '../planning/http/week.api';
import { privacyApi } from '../privacy.routes';
import { healthApi } from '../progress/http/health.api';
import { progressApi } from '../progress/http/progress.api';
import { mobileEventsApi } from '../observability/mobile-events.api';
import { Ingress } from './middleware';

/** Read once, when the module loads: the annotation below is fixed from then on. */
const underTest = Effect.runSync(Config.String('NODE_ENV').pipe(Config.withDefault(''))) === 'test';

/** `Ingress` is added last, so it wraps every other middleware. */
export const GloupsApi = HttpApi.make('gloups')
  .add(agentsApi)
  .add(analysisApi)
  .add(batchApi)
  .add(billingApi)
  .add(catalogApi)
  .add(coachApi)
  .add(daysApi)
  .add(favoritesApi)
  .add(healthApi)
  .add(ideasApi)
  .add(mealsApi)
  .add(mobileEventsApi)
  .add(plannedApi)
  .add(privacyApi)
  .add(profileApi)
  .add(progressApi)
  .add(shoppingApi)
  .add(weekApi)
  .middleware(Ingress)
  .annotate(OpenApi.Title, 'Gloups API')
  .annotate(OpenApi.Version, '0.1.0')
  /**
   * Answers are not re-validated: a stored value outside a contract's limits should
   * still reach the app. Tests refuse a field no schema lists, because production
   * would drop it without a word.
   */
  .annotate(HttpApi.SuccessParseOptions, {
    disableChecks: true,
    onExcessProperty: underTest ? 'error' : 'ignore',
  });
