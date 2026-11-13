import { useColorScheme } from "react-native";

import { darkTheme, lightTheme } from "./tokens";
import type { Theme } from "./tokens";

export const useTheme = (): Theme =>
  useColorScheme() === "dark" ? darkTheme : lightTheme;
