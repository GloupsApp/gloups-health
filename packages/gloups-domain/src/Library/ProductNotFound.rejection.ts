import * as Domain from '@alchemy.run/domain';

/** Nobody knows this barcode: not the source, nor any copy kept here. */
export class ProductNotFound extends Domain.Rejection('ProductNotFound', {}, { httpApiStatus: 404 }) {}
