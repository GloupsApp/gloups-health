const { withEntitlementsPlist } = require("expo/config-plugins");

// expo-notifications adds aps-environment unconditionally, but a free personal team cannot
// sign the Push Notifications capability, and the app's reminders are local notifications.
module.exports = function withoutPushEntitlement(config) {
  return withEntitlementsPlist(config, (entitlements) => {
    delete entitlements.modResults["aps-environment"];

    return entitlements;
  });
};
