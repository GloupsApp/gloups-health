import { semantics } from "@expo/ui/jetpack-compose/modifiers";
import type { ButtonProps } from "@gloups/ui";

export const buttonLabel = (
  label: string
): Pick<ButtonProps, "label" | "modifiers"> => ({
  label,
  modifiers: [semantics({ contentDescription: label })],
});
