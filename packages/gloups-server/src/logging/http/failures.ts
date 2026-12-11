import { Effect } from 'effect';
import { BadRequest, type Forbidden, NotFound, type Unauthorized, type Unavailable } from '../../http/errors';
import { refuseUpstream } from '../../http/upstream';
import { MEAL_FAILURE_CODE } from '../domain/errors';
import type {
  AlternativeNotFound,
  ItemNotFound,
  ItemNotMeasurable,
  LastItem,
  MealNotFound,
  MealUpstream,
  NotFood,
  NothingMeasured,
  WholeMeal,
} from '../domain/errors';

type MealFailure =
  | AlternativeNotFound
  | ItemNotFound
  | ItemNotMeasurable
  | LastItem
  | MealNotFound
  | MealUpstream
  | NotFood
  | NothingMeasured
  | WholeMeal;

/** The one place a meal failure takes on an HTTP shape. */
export function refuseMeal(
  error: MealFailure,
): Effect.Effect<never, BadRequest | Forbidden | NotFound | Unauthorized | Unavailable> {
  switch (error._tag) {
    case 'MealUpstream':
      return refuseUpstream(error.cause);
    case 'AlternativeNotFound':
    case 'ItemNotFound':
    case 'ItemNotMeasurable':
    case 'MealNotFound':
      return Effect.fail(NotFound.make({ message: MEAL_FAILURE_CODE[error._tag] }));
    case 'LastItem':
    case 'NotFood':
    case 'NothingMeasured':
    case 'WholeMeal':
      return Effect.fail(BadRequest.make({ message: MEAL_FAILURE_CODE[error._tag] }));
  }
}
