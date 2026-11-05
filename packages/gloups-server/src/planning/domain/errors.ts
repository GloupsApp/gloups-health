import { Schema } from 'effect';

export class PlannedMealNotFound extends Schema.TaggedError<PlannedMealNotFound, { readonly brand: unique symbol }>()(
  'PlannedMealNotFound',
  {},
) {}

export class SourceMealNotFound extends Schema.TaggedError<SourceMealNotFound, { readonly brand: unique symbol }>()(
  'SourceMealNotFound',
  {},
) {}
