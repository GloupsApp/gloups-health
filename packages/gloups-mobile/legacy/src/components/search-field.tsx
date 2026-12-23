import { useEffect, useEffectEvent, useState } from "react";
import { TextInput, View } from "react-native";

import { Icon } from "@/components/icon";
import { useTheme } from "@/theme/use-theme";

/**
 * The typing lives here, and only the settled word leaves. A screen that holds
 * the letters itself redraws its whole list on every key, which is what makes
 * a search feel heavy on a phone.
 */
export const SearchField = ({
  placeholder,
  onSearch,
  autoFocus = false,
  delayMs = 300,
}: {
  placeholder: string;
  onSearch: (query: string) => void;
  autoFocus?: boolean;
  delayMs?: number;
}) => {
  const theme = useTheme();
  const [text, setText] = useState("");
  const search = useEffectEvent(onSearch);

  useEffect(() => {
    const timer = setTimeout(
      () => search(text.trim()),
      text === "" ? 0 : delayMs
    );

    return () => clearTimeout(timer);
  }, [text, delayMs]);

  return (
    <View
      style={{
        alignItems: "center",
        backgroundColor: theme.color.surface,
        borderRadius: theme.radius.pill,
        flexDirection: "row",
        gap: 6,
        minHeight: 44,
        paddingHorizontal: 12,
      }}
    >
      <Icon name="search" size={17} color={theme.color.inkSecondary} />
      <TextInput
        value={text}
        onChangeText={setText}
        autoFocus={autoFocus}
        autoCorrect={false}
        clearButtonMode="while-editing"
        placeholder={placeholder}
        placeholderTextColor={theme.color.inkSecondary}
        returnKeyType="search"
        style={{
          flex: 1,
          ...theme.font.body,
          color: theme.color.ink,
          fontSize: 17,
          paddingVertical: 10,
        }}
      />
    </View>
  );
};
