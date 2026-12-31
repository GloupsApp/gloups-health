import * as Arr from 'effect/Array';
import * as Rec from 'effect/Record';
import * as Schema from 'effect/Schema';

const KEY_ORDER = ['description', 'default', 'minItems', 'maxItems', 'type', 'anyOf', 'exclusiveMinimum'];

function isPlainType(member: unknown): member is { type: string } {
  return (
    typeof member === 'object' &&
    member !== null &&
    Arr.join(Rec.keys(member as Record<string, unknown>), ',') === 'type'
  );
}

function tidy(value: unknown): unknown {
  if (Arr.isArray(value)) return Arr.map(value, (item) => tidy(item));
  if (typeof value !== 'object' || value === null) return value;
  const { additionalProperties: _open, ...node } = value as Record<string, unknown>;
  const { anyOf } = node;
  if (Arr.isArray(anyOf) && anyOf.length === 2 && Arr.every(anyOf, isPlainType) && anyOf[1]?.type === 'null') {
    delete node.anyOf;
    node.type = [anyOf[0]?.type, 'null'];
  }
  const first = Arr.filter(KEY_ORDER, (key) => key in node);
  const rest = Arr.filter(Rec.keys(node), (key) => !KEY_ORDER.includes(key));
  return Rec.fromEntries(Arr.map([...first, ...rest], (key) => [key, tidy(node[key])] as const));
}

/**
 * A schema as the model reads it, inlined in its prompt. Written the same way
 * whatever produced it, so a change here is a change to every prompt.
 */
export function modelSchema(schema: Schema.Top): Record<string, unknown> {
  return tidy(Schema.toJsonSchemaDocument(schema).schema) as Record<string, unknown>;
}
