import { useEffect, useRef, useState, type ComponentProps } from 'react';
import { TextInput } from 'react-native';
import { useTheme } from '@/theme/useTheme';
import { formatDecimal } from '@/i18n/format';

const write = (value: number | null) => (value === null ? '' : formatDecimal(value));

/**
 * The typing lives here, and only a settled figure leaves: "72," on its way to
 * 72,5 stays on screen, and the screen is not redrawn at every key.
 */
export function NumberField({
  value,
  onChange,
  style,
  accessibilityLabel,
  placeholder,
}: {
  /** Null while nothing is chosen: the field stays empty and shows the placeholder. */
  value: number | null;
  onChange: (value: number) => void;
  style: ComponentProps<typeof TextInput>['style'];
  accessibilityLabel: string;
  placeholder?: string;
}) {
  const theme = useTheme();
  const [text, setText] = useState(write(value));
  const change = useRef(onChange);
  change.current = onChange;

  // A value set from outside, a fix offered by the button, replaces the letters.
  useEffect(() => {
    setText((current) => (value !== null && Number(current.replace(',', '.')) === value ? current : write(value)));
  }, [value]);

  useEffect(() => {
    const figure = Number(text.replace(',', '.'));
    if (text === '' || !(figure > 0) || figure === value) return;
    const timer = setTimeout(() => change.current(figure), 500);
    return () => clearTimeout(timer);
  }, [text, value]);

  return (
    <TextInput
      value={text}
      onChangeText={setText}
      onEndEditing={() => {
        const figure = Number(text.replace(',', '.'));
        if (figure > 0 && figure !== value) change.current(figure);
        else setText(write(value));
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
}
