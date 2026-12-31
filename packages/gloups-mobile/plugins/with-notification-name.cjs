const { AndroidConfig, withStringsXml } = require("expo/config-plugins");

// expo-notifications puts all that we send in one channel, which the system's
// settings then name "Miscellaneous". The French name is in locales/fr.json.
const CHANNEL = {
  name: "expo_notifications_fallback_channel_name",
  value: "Timers and reminders",
};

module.exports = function withNotificationName(config) {
  return withStringsXml(config, (strings) => {
    AndroidConfig.Strings.setStringItem(
      [AndroidConfig.Resources.buildResourceItem(CHANNEL)],
      strings.modResults
    );

    return strings;
  });
};
