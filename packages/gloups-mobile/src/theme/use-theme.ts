import { useColorScheme } from "react-native";

import { darkTheme, lightTheme } from "./tokens";
import type { Theme } from "./tokens";

export function useTheme(): Theme {
  return useColorScheme() === "dark" ? darkTheme : lightTheme;
}
