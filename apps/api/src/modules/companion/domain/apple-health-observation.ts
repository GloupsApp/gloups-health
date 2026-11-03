export interface HealthSource {
  readonly id: string;
  readonly name: string;
  readonly productType: string | null;
}

export interface HealthObservation {
  readonly id: string;
  readonly startsAt: string;
  readonly endsAt: string;
  readonly source: HealthSource;
  readonly recordedAt: string | null;
  readonly timeZone: string | null;
}

export const healthImportWindowMs = 7 * 24 * 60 * 60 * 1000;
