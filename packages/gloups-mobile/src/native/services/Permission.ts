/**
 * What the person lets the app do. `askable`: the system's question can still
 * be shown. `blocked`: only the system's settings can change the answer.
 */
export type Permission = "granted" | "askable" | "blocked";

/** The part of Expo's answer about a permission that the app reads. */
export interface PermissionResponse {
  readonly granted: boolean;
  readonly canAskAgain: boolean;
}

export const permissionOf = ({
  granted,
  canAskAgain,
}: PermissionResponse): Permission => {
  if (granted) {
    return "granted";
  }

  return canAskAgain ? "askable" : "blocked";
};
