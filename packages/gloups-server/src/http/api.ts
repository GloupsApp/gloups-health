import { HttpApi } from 'effect/http-api';
import { authApi } from '../account/http/auth.api';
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
import { Ingress } from './middleware';

/** `Ingress` is added last, so it wraps every other middleware. */
export const GloupsApi = HttpApi.make('gloups')
  .add(analysisApi)
  .add(authApi)
  .add(batchApi)
  .add(billingApi)
  .add(catalogApi)
  .add(coachApi)
  .add(daysApi)
  .add(favoritesApi)
  .add(healthApi)
  .add(ideasApi)
  .add(mealsApi)
  .add(plannedApi)
  .add(privacyApi)
  .add(profileApi)
  .add(progressApi)
  .add(shoppingApi)
  .add(weekApi)
  .middleware(Ingress);
