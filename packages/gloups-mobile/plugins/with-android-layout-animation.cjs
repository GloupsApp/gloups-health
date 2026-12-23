const { withMainApplication } = require("expo/config-plugins");

const LOAD = "    loadReactNative(this)\n";
const FLAGS = "com.facebook.react.internal.featureflags";

const ENABLE = `    // Rows leaving a list close the gap with a movement, as on iOS. Loading React
    // Native already set its flags, and it takes them once, so this replaces them
    // with the same ones and layout animations. A flag read before that would
    // leave the app on two sets of flags, and this answer is the only sign of it.
    ${FLAGS}.ReactNativeFeatureFlags.dangerouslyForceOverride(
      object : ${FLAGS}.ReactNativeNewArchitectureFeatureFlagsDefaults() {
        override fun enableLayoutAnimationsOnAndroid(): Boolean = true
      }
    )?.let { android.util.Log.w("Gloups", "React Native flags read before their override: $it") }
`;

const enableLayoutAnimation = (source) => {
  if (source.includes(ENABLE)) {
    return source;
  }

  if (!source.includes(LOAD)) {
    throw new Error("Review where the Android template loads React Native");
  }

  return source.replace(LOAD, `${LOAD}${ENABLE}`);
};

module.exports = function withAndroidLayoutAnimation(config) {
  return withMainApplication(config, (application) => {
    application.modResults.contents = enableLayoutAnimation(
      application.modResults.contents
    );

    return application;
  });
};
