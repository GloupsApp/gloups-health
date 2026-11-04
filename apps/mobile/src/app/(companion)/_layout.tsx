import { Stack } from "expo-router";

import { useAccount } from "../../account-context";
import { CompanionSessionProvider } from "../../companion-session";

export const unstable_settings = {
  anchor: "(tabs)",
};

const CompanionLayout = () => {
  const { accountId } = useAccount();

  return (
    <CompanionSessionProvider key={accountId}>
      <Stack screenOptions={{ headerShown: false }}>
        <Stack.Screen name="(tabs)" />
        <Stack.Screen name="account" />
        <Stack.Screen name="apple-health" />
        <Stack.Screen name="companion-sharing" />
        <Stack.Screen name="companion-context" />
      </Stack>
    </CompanionSessionProvider>
  );
};

export default CompanionLayout;
