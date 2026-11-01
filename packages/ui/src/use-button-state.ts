import { useColorScheme } from "react-native";

import { buttonThemes } from "./button.tokens";
import type { ButtonProps } from "./button.types";

export const useButtonState = (props: ButtonProps) => {
  const systemScheme = useColorScheme();
  const scheme = props.colorScheme ?? systemScheme ?? "light";
  const palette = buttonThemes[scheme];
  const blocked = Boolean(props.disabled || props.loading);
  const destructive = props.tone === "destructive";
  const accent = destructive ? palette.destructive : palette.primary;
  const onAccent = destructive ? palette.onDestructive : palette.onPrimary;

  const label = props.loading
    ? (props.loadingLabel ?? "Please wait…")
    : props.label;

  let foreground: string =
    (props.variant ?? "primary") === "primary" ? onAccent : accent;

  if (blocked) {
    foreground = palette.onDisabled;
  }

  const handlePress = () => {
    if (!blocked) {
      props.onPress();
    }
  };

  return { accent, blocked, foreground, handlePress, label, palette, scheme };
};
