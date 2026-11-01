const { getDefaultConfig } = require("expo/metro-config");
const { withStorybook } = require("@storybook/react-native/withStorybook");

// The wrapper swaps the Router entry only when STORYBOOK_ENABLED=true.
module.exports = withStorybook(getDefaultConfig(__dirname));
