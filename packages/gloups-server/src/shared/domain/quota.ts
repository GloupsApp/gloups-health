export interface QuotaState {
  readonly used: number;
  /** null means unlimited: JSON has no Infinity, so say it in the type. */
  readonly limit: number | null;
  readonly remaining: number | null;
}
