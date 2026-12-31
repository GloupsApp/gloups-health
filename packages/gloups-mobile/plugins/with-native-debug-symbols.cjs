const { withAppBuildGradle } = require("expo/config-plugins");

// Gradle strips a release's native libraries, and the store then shows their
// crashes without function names. This puts the symbols in the bundle. It names
// the release build type itself, so Gradle fails if the template drops it.
const SYMBOLS = `
android.buildTypes.release.ndk.debugSymbolLevel = 'FULL'
`;

module.exports = function withNativeDebugSymbols(config) {
  return withAppBuildGradle(config, (gradle) => {
    if (!gradle.modResults.contents.includes(SYMBOLS)) {
      gradle.modResults.contents += SYMBOLS;
    }

    return gradle;
  });
};
