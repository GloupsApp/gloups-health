import { gloupsThemes } from "@gloups/ui";
import type { GloupsColorScheme, GloupsTheme } from "@gloups/ui";
import { createContext, useContext } from "react";

interface CatalogTheme {
  colorScheme: GloupsColorScheme;
  palette: GloupsTheme;
}

export const CatalogThemeContext = createContext<CatalogTheme>({
  colorScheme: "light",
  palette: gloupsThemes.light,
});

export const useCatalogTheme = () => useContext(CatalogThemeContext);
