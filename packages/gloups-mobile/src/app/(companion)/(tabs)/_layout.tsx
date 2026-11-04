import { gloupsThemes } from "@gloups/ui";
import { NativeTabs } from "@gloups/ui/native-tabs";
import { useColorScheme } from "react-native";

import settingsIcon from "../../../tab-icons/settings.png";
import todayIcon from "../../../tab-icons/today.png";

const todayLabel = "Today";
const settingsLabel = "Settings";

const CompanionTabs = () => {
  const theme = gloupsThemes[useColorScheme() ?? "light"];

  return (
    <NativeTabs
      backBehavior="initialRoute"
      backgroundColor={theme.surface}
      iconColor={{ default: theme.muted, selected: theme.ink }}
      indicatorColor={theme.accentSurface}
      labelStyle={{
        default: { color: theme.muted },
        selected: { color: theme.ink },
      }}
    >
      <NativeTabs.Trigger
        accessibilityLabel={todayLabel}
        name="today"
        testID="home-today-tab"
      >
        <NativeTabs.Trigger.Icon
          sf={{
            default: "checkmark.square",
            selected: "checkmark.square.fill",
          }}
          src={todayIcon}
        />
        <NativeTabs.Trigger.Label>{todayLabel}</NativeTabs.Trigger.Label>
      </NativeTabs.Trigger>
      <NativeTabs.Trigger
        accessibilityLabel={settingsLabel}
        name="settings"
        testID="home-settings-tab"
      >
        <NativeTabs.Trigger.Icon sf="gearshape" src={settingsIcon} />
        <NativeTabs.Trigger.Label>{settingsLabel}</NativeTabs.Trigger.Label>
      </NativeTabs.Trigger>
    </NativeTabs>
  );
};

export default CompanionTabs;
