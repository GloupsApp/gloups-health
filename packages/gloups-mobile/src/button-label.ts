import type { ButtonProps } from "@gloups/ui";

export const buttonLabel = (
  label: string
): Pick<ButtonProps, "label" | "modifiers"> => ({ label });
