import { useEffect, useEffectEvent, useState } from "react";
import type { ComponentProps } from "react";
import { TextInput } from "react-native";

import { formatDecimal } from "@/i18n/format";
import { useTheme } from "@/theme/use-theme";

const write = (value: number | null) =>
  value === null ? "" : formatDecimal(value);

/**
 * The typing lives here, and only a settled figure leaves: "72," on its way to
 * 72,5 stays on screen, and the screen is not redrawn at every key.
 */
export const NumberField = ({
  value,
  onChange,
  style,
  accessibilityLabel,
  placeholder,
}: {
  /** Null while nothing is chosen: the field stays empty and shows the placeholder. */
  value: number | null;
  onChange: (value: number) => void;
  style: ComponentProps<typeof TextInput>["style"];
  accessibilityLabel: string;
  placeholder?: string;
}) => {
  const theme = useTheme();
  const [text, setText] = useState(write(value));
  const change = useEffectEvent(onChange);

  // A value set from outside, a fix offered by the button, replaces the letters.
  const [shown, setShown] = useState(value);

  if (!Object.is(shown, value)) {
    setShown(value);
    setText(
      value !== null && Number(text.replace(",", ".")) === value
        ? text
        : write(value)
    );
  }

  useEffect(() => {
    const figure = Number(text.replace(",", "."));

    if (text === "" || !(figure > 0) || figure === value) {
      return;
    }

    const timer = setTimeout(() => change(figure), 500);

    return () => clearTimeout(timer);
  }, [text, value]);

  return (
    <TextInput
      value={text}
      onChangeText={setText}
      onEndEditing={() => {
        const figure = Number(text.replace(",", "."));

        if (figure > 0 && figure !== value) {
          onChange(figure);
        } else {
          setText(write(value));
        }
      }}
      keyboardType="decimal-pad"
      selectTextOnFocus
      placeholder={placeholder}
      placeholderTextColor={theme.color.inkTertiary}
      accessibilityLabel={accessibilityLabel}
      // iOS draws a single-line field's text low under a line height: without one it centres like its unit beside it.
      style={[style, { lineHeight: undefined }]}
    />
  );
};
