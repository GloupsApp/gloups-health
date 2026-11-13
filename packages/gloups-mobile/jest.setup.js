// Jest has no native Worklets, and Reanimated's mock still loads them.
jest.mock("react-native-worklets", () =>
  require("react-native-worklets/src/mock")
);

// Reanimated 4.7 runs its native initializer under Jest, which JSReanimated cannot serve.
jest.mock("react-native-reanimated/src/initializers", () => ({
  initializeReanimatedModule: () => {},
}));

jest.mock("react-native-reanimated", () =>
  require("react-native-reanimated/mock")
);

jest.mock("expo-secure-store", () => {
  const store = {};

  return {
    deleteItemAsync: jest.fn(async (key) => {
      delete store[key];
    }),
    getItemAsync: jest.fn(async (key) => store[key] ?? null),
    setItemAsync: jest.fn(async (key, value) => {
      store[key] = value;
    }),
  };
});

jest.mock("@react-native-async-storage/async-storage", () => {
  const store = {};

  return {
    getItem: jest.fn(async (key) => store[key] ?? null),
    getMany: jest.fn(async (keys) =>
      Object.fromEntries(keys.map((key) => [key, store[key] ?? null]))
    ),
    removeItem: jest.fn(async (key) => {
      delete store[key];
    }),
    removeMany: jest.fn(async (keys) => {
      for (const key of keys) delete store[key];
    }),
    setItem: jest.fn(async (key, value) => {
      store[key] = value;
    }),
    setMany: jest.fn(async (entries) => {
      Object.assign(store, entries);
    }),
  };
});

// No window to measure in a test renderer, and every screen asks for insets.
jest.mock("react-native-safe-area-context", () => {
  const actual = jest.requireActual("react-native-safe-area-context");

  return {
    ...actual,
    useSafeAreaInsets: () => ({ bottom: 34, left: 0, right: 0, top: 47 }),
  };
});

// The suites were written against the French copy; English has its own in src/i18n.
jest.mock("expo-localization", () => ({
  getLocales: () => [
    { languageCode: "fr", languageTag: "fr-FR", regionCode: "FR" },
  ],
  useLocales: () => [
    { languageCode: "fr", languageTag: "fr-FR", regionCode: "FR" },
  ],
}));

// The app loads i18n from its root layout; a component rendered alone needs it too.
require("./src/i18n");
