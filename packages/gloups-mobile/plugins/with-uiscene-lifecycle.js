const { withAppDelegate, withInfoPlist } = require('expo/config-plugins');

// Mirrors @config-plugins/expo-uiscene-lifecycle, which is not on npm yet: an app
// built with Xcode 27 aborts at launch unless it adopts the UIKit scene lifecycle.
const LEGACY_DELEGATE = 'class AppDelegate: ExpoAppDelegate {';
const SCENE_DELEGATE = 'class AppDelegate: ExpoAppDelegate, ExpoReactNativeFactoryProvider {';
// The scene delegate starts React Native into its own window instead.
const LEGACY_STARTUP = `    window = UIWindow(frame: UIScreen.main.bounds)
    factory.startReactNative(
      withModuleName: "main",
      in: window,
      launchOptions: launchOptions)
`;

module.exports = function withUISceneLifecycle(config) {
  config = withAppDelegate(config, (config) => {
    const { contents, language } = config.modResults;
    if (contents.includes(SCENE_DELEGATE)) return config;
    if (language !== 'swift' || !contents.includes(LEGACY_DELEGATE) || !contents.includes(LEGACY_STARTUP)) {
      throw new Error('with-uiscene-lifecycle expects the standard Expo SDK 57 Swift AppDelegate');
    }
    config.modResults.contents = contents.replace(LEGACY_DELEGATE, SCENE_DELEGATE).replace(LEGACY_STARTUP, '');
    return config;
  });

  return withInfoPlist(config, (config) => {
    config.modResults.UIApplicationSceneManifest = {
      UIApplicationSupportsMultipleScenes: false,
      UISceneConfigurations: {
        UIWindowSceneSessionRoleApplication: [
          {
            UISceneConfigurationName: 'Default Configuration',
            UISceneDelegateClassName: 'EXExpoAppSceneDelegate',
          },
        ],
      },
    };
    return config;
  });
};
