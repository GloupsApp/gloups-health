/** @type {import('@bacons/apple-targets/app.plugin').ConfigFunction} */
module.exports = (config) => ({
  bundleIdentifier: ".widget",
  deploymentTarget: "17.0",
  displayName: "Gloups",
  entitlements: {
    "com.apple.security.application-groups":
      config.ios.entitlements["com.apple.security.application-groups"],
  },
  frameworks: ["SwiftUI", "WidgetKit"],
  name: "GloupsWidget",
  type: "widget",
});
