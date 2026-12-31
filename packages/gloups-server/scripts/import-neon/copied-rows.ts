import { Estimated } from '@gloups/domain/Ai/Estimation';
import { AdditiveFacts, StoredProduct } from '@gloups/domain/rules/product';
import { Array as Arr, DateTime, Option, Order, Record as Rec, Schema, Struct } from 'effect';
import type { Copied, Row } from '../../src/Cutover/CutoverApi.ts';
import { canonical, digestOf, toJson } from '../../src/Cutover/digest.ts';
import type { RawRow, Source } from './source.ts';

/** Better Auth's columns of a person. The journal takes the others. */
const SIGN_IN = ['id', 'name', 'email', 'emailVerified', 'image', 'createdAt', 'updatedAt'] as const;

/** As Better Auth writes D1: a list or an object as JSON text, a yes or no as a number, an instant as ISO text. */
const cell = (value: unknown) => {
  if (value === null || typeof value === 'string' || typeof value === 'number') return value;
  return typeof value === 'boolean' ? Number(value) : toJson(value);
};
const asKept = (rows: readonly RawRow[]) => Arr.map(rows, (row): Row => Rec.map(row, cell));

const millis = (value: unknown) =>
  typeof value === 'string' ? Option.match(DateTime.make(value), { onNone: () => value, onSome: DateTime.toEpochMillis }) : value;

/** One JSON text of a schema of the domain, or none for a row that no longer fits it. */
const textOf = <S extends Schema.ConstraintCodec<unknown, unknown>>(schema: S) => {
  const read = Schema.decodeUnknownOption(schema);
  const write = Schema.encodeOption(Schema.fromJsonString(schema));
  return (value: unknown) => Option.flatMap(read(value), write);
};
const productText = textOf(StoredProduct);
const additiveText = textOf(AdditiveFacts);
const estimateText = textOf(Estimated);

const productOf = ({ fetchedAt, macrosFilled, version, ...product }: RawRow) => ({
  product: {
    ...product,
    // The old code read a missing list as an empty one.
    additives: product['additives'] ?? [],
    allergens: product['allergens'] ?? [],
    categories: product['categories'] ?? [],
  },
  version,
  fetchedAt: millis(fetchedAt),
  macrosFilled,
});

export interface CopiedRows {
  readonly table: Copied;
  readonly rows: readonly Row[];
  /** The rows that no longer fit: the old server passed over them too, and asked again. */
  readonly passedOver: number;
}

/** The rows of the three tables shared by everyone, whose value is kept as one text. */
function shared(input: {
  readonly table: Copied;
  readonly from: readonly RawRow[];
  readonly row: (raw: RawRow) => Option.Option<Row>;
}): CopiedRows {
  const rows = Arr.getSomes(Arr.map(input.from, input.row));
  return { table: input.table, rows, passedOver: input.from.length - rows.length };
}

const whole = (table: Copied, from: readonly RawRow[]): CopiedRows => ({ table, rows: asKept(from), passedOver: 0 });

/** Every table that is copied row by row, parents first. */
export function copiedRows({ rows }: Source): readonly CopiedRows[] {
  return [
    whole('user', Arr.map(rows.user, (row) => Struct.pick(row, SIGN_IN))),
    whole('session', rows.session),
    whole('account', rows.account),
    whole('verification', rows.verification),
    whole('oauthResource', rows.oauthResource),
    whole('oauthClient', rows.oauthClient),
    whole('oauthClientResource', rows.oauthClientResource),
    whole('oauthRefreshToken', rows.oauthRefreshToken),
    whole('oauthAccessToken', rows.oauthAccessToken),
    whole('oauthConsent', rows.oauthConsent),
    whole('oauthClientAssertion', rows.oauthClientAssertion),
    whole(
      'ai_spend',
      // What writing to the model's own cache cost was not counted apart.
      Arr.map(rows.aiSpend, (row) => ({ ...row, cacheWriteTokens: 0, createdAt: millis(row['createdAt']) })),
    ),
    shared({
      table: 'product',
      from: rows.product,
      row: (raw) => Option.map(productText(productOf(raw)), (stored) => ({ barcode: String(raw['barcode']), stored })),
    }),
    shared({
      table: 'additive',
      from: rows.additive,
      row: (raw) => Option.map(additiveText(raw), (facts) => ({ code: String(raw['code']), facts })),
    }),
    shared({
      table: 'estimate',
      from: rows.analysisCache,
      row: (raw) =>
        Option.map(estimateText({ estimation: raw['result'], model: raw['model'] }), (estimated) => ({
          key: String(raw['hash']),
          estimated,
        })),
    }),
  ];
}

/** Of a table's rows, whatever order they and their columns come in. An empty column counts as none. */
export const digestRows = (rows: readonly Row[]) =>
  digestOf(Arr.join(Arr.sort(Arr.map(rows, (row) => canonical(Rec.filter(row, (value) => value !== null))), Order.String), '\n'));
