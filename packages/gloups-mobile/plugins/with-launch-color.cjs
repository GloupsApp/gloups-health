const { withMod } = require("expo/config-plugins");

// The colours expo-splash-screen adds to the project, light and dark.
const COLOR = "SplashScreenBackground";

// Without an image, expo-splash-screen adds its colours and leaves the launch
// screen on the system's own: the app would open on white, then turn cream.
// Name this plugin before that one, whose reader of the file must come last.
module.exports = function withLaunchColor(config) {
  return withMod(config, {
    platform: "ios",
    mod: "splashScreenStoryboard",
    action: (storyboard) => {
      const { document } = storyboard.modResults;
      const [view] =
        document.scenes[0].scene[0].objects[0].viewController[0].view;

      view.color = [{ $: { key: "backgroundColor", name: COLOR } }];
      document.resources[0].namedColor = [{ $: { name: COLOR } }];

      return storyboard;
    },
  });
};
