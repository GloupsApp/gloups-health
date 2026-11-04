export function requireRow<T>(row: T | undefined): T {
  if (row === undefined) throw new Error('Expected a database row');
  return row;
}
