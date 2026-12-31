import * as Domain from '@alchemy.run/domain';
import { Gloups } from '@gloups/domain/Gloups.model';
import { PersonId } from '@gloups/domain/Person.id';
import { Schema } from 'effect';
import { HttpApi, HttpApiEndpoint, HttpApiGroup } from 'effect/http-api';
import { OwnerOnly } from '../Edge/OwnerOnly.ts';
import { History, Outcome } from './histories.ts';

/*
 * What scripts/import-neon asks of the new API while production's data moves.
 * It is served then and at no other time. All of src/Cutover goes afterwards.
 */

/**
 * The tables copied row by row, parents first, so that every foreign key finds
 * its row, each with the column that names one.
 */
export const COPIED = {
  user: 'id',
  session: 'id',
  account: 'id',
  verification: 'id',
  oauthResource: 'id',
  oauthClient: 'id',
  oauthClientResource: 'id',
  oauthRefreshToken: 'id',
  oauthAccessToken: 'id',
  oauthConsent: 'id',
  oauthClientAssertion: 'id',
  ai_spend: 'id',
  product: 'barcode',
  additive: 'code',
  estimate: 'key',
} as const;
export type Copied = keyof typeof COPIED;

const CopiedTable = Schema.Literals([
  'user',
  'session',
  'account',
  'verification',
  'oauthResource',
  'oauthClient',
  'oauthClientResource',
  'oauthRefreshToken',
  'oauthAccessToken',
  'oauthConsent',
  'oauthClientAssertion',
  'ai_spend',
  'product',
  'additive',
  'estimate',
]);

/** A row as SQLite keeps it. Its column names become part of a statement. */
export const Row = Schema.Record(
  Schema.String.check(Schema.isPattern(/^[A-Za-z]+$/u)),
  Schema.NullOr(Schema.Union([Schema.String, Schema.Finite])),
);
export type Row = typeof Row.Type;

/** How many rows one answer holds. Fewer, and the table is over. */
export const PAGE = 500;

const tables = HttpApiGroup.make('tables')
  .add(
    /** Leaves a row that is already there as it is, and says how many were not. */
    HttpApiEndpoint.post('write', '/import/tables/:table', {
      params: { table: CopiedTable },
      payload: Schema.Struct({ rows: Schema.Array(Row) }),
      success: Schema.Struct({ written: Schema.Int }),
    }),
  )
  .add(
    HttpApiEndpoint.get('read', '/import/tables/:table', {
      params: { table: CopiedTable },
      query: { after: Schema.String },
      success: Schema.Array(Row),
    }),
  )
  .middleware(OwnerOnly);

const journal = HttpApiGroup.make('journal')
  .add(
    /** Brings histories in, or only says what became of them: one outcome for each, in the same order. */
    HttpApiEndpoint.post('bring', '/import/histories', {
      payload: Schema.Struct({ write: Schema.Boolean, histories: Schema.Array(History) }),
      success: Schema.Array(Outcome),
    }),
  )
  .add(
    /** Those of these people who asked the new server to forget them. */
    HttpApiEndpoint.post('erased', '/import/erased', {
      payload: Schema.Struct({ people: Schema.Array(PersonId) }),
      success: Schema.Array(PersonId),
    }),
  )
  .middleware(OwnerOnly);

const photos = HttpApiGroup.make('photos')
  .add(
    /** Those of these photos that are not in the bucket. */
    HttpApiEndpoint.post('missing', '/import/photos', {
      payload: Schema.Struct({ keys: Schema.Array(Schema.String) }),
      success: Schema.Array(Schema.String),
    }),
  )
  .middleware(OwnerOnly);

export class CutoverApi extends HttpApi.make('gloups-cutover').add(tables).add(journal).add(photos) {}

/** Where `CutoverJournal` answers. */
export const JOURNAL_PATH = '/import/journal';

/** The header that says, beside the owner's secret, whose journal is read. */
export const PERSON_HEADER = 'x-gloups-person';

/** What an export is made of, for whomever the owner names. Nothing in it writes. */
export class CutoverJournal extends Domain.Api('CutoverJournal', {
  model: Gloups,
  commands: [],
  views: ['Conversation'],
  queries: ['ExportAccount', 'ExportMonth', 'ExportCoach'],
}) {}
