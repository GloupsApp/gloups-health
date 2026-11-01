const { getSentryExpoConfig } = require("@sentry/react-native/metro");
const { withStorybook } = require("@storybook/react-native/withStorybook");

// The wrapper swaps the Router entry only when STORYBOOK_ENABLED=true.
module.exports = withStorybook(
  getSentryExpoConfig(__dirname, {
    annotateReactComponents: false,
    enableSourceContextInDevelopment: false,
    includeWebFeedback: false,
    includeWebReplay: false,
    optionsFile: Boolean(process.env.EXPO_PUBLIC_CRASH_DSN),
  })
);
