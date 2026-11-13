// The app loads i18n from its root layout; a component rendered alone needs it too.
import "./src/i18n";

// Reanimated 4.7 runs its native initializer under Jest, which JSReanimated
// cannot serve. Its index loads it by a relative path, which the module mapper
// in package.json cannot reach, so this one stays a mock.
jest.mock("react-native-reanimated/src/initializers", () => ({
  initializeReanimatedModule: () => {
    // Nothing to initialize without the native module.
  },
}));
