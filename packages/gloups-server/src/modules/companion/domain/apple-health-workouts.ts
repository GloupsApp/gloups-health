import type { HealthObservation } from "@companion/domain/apple-health-observation";

export type WorkoutActivity =
  | "cycling"
  | "hiking"
  | "other"
  | "running"
  | "strength"
  | "swimming"
  | "walking"
  | "yoga";

export interface WorkoutSample extends HealthObservation {
  readonly activity: WorkoutActivity;
  readonly originalType: number;
  readonly distanceMeters: number | null;
  readonly energyKcal: number | null;
}
