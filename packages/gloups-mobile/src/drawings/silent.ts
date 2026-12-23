/**
 * For what a screen reader leaves to the words around it, and a finger goes
 * through: every drawing.
 */
export const SILENT = {
  accessibilityElementsHidden: true,
  importantForAccessibility: "no-hide-descendants",
  pointerEvents: "none",
} as const;
