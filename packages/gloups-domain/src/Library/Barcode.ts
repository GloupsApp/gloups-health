import * as Schema from 'effect/Schema';

import { isValidBarcode } from '../rules/product.ts';

/** What a packaging carries. Anything else is refused before anyone is asked about it. */
export const Barcode = Schema.String.check(Schema.makeFilter(isValidBarcode, { expected: 'a barcode' }));
