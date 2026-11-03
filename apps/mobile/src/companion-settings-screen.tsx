import { healthStoragePurpose } from "@gloups/contracts";
import type { CompanionSettings } from "@gloups/contracts";
import {
  Button,
  Column,
  gloupsCardThemes,
  gloupsColors,
  gloupsThemes,
  Host,
} from "@gloups/ui";
import type { ButtonProps, GloupsColorScheme } from "@gloups/ui";
import { useState } from "react";
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  useColorScheme,
  View,
} from "react-native";

import { buttonLabel } from "./button-label";
import { CompanionActionLabel } from "./companion-action-label";
import { CompanionIcon } from "./companion-icon";
import type { CompanionSettingsState } from "./companion-settings-store";
import type { useCompanionSettings } from "./use-companion-settings";

const focusLabels = {
  everyday_movement: "Everyday movement",
  sleep_consistency: "Sleep consistency",
  understanding_meals: "Understanding meals",
} satisfies Record<NonNullable<CompanionSettings["focus"]>, string>;

const focusOptions = [
  "sleep_consistency",
  "everyday_movement",
  "understanding_meals",
] as const;

type SettingsAction = Pick<ButtonProps, "variant"> & {
  label: string;
  onPress: () => void;
};

const createStyles = (colorScheme: GloupsColorScheme) => {
  const theme = gloupsThemes[colorScheme];
  const cardTheme = gloupsCardThemes[colorScheme];

  const styles = StyleSheet.create({
    action: { alignSelf: "stretch", width: "100%" as const },
    button: { width: "100%" as const },
    content: { gap: 18 },
    detail: { color: theme.muted, fontSize: 14, lineHeight: 22 },
    explanation: {
      backgroundColor: cardTheme.background,
      borderRadius: 18,
      gap: 16,
      padding: 18,
    },
    group: {
      backgroundColor: cardTheme.background,
      borderRadius: 20,
      paddingHorizontal: 16,
    },
    label: { color: theme.muted, fontSize: 13, lineHeight: 20 },
    privacyAction: {
      alignItems: "center",
      flexDirection: "row",
      gap: 12,
      minHeight: 48,
      paddingVertical: 10,
    },
    privacyLabel: {
      color: theme.protein,
      flex: 1,
      fontSize: 14,
      fontWeight: "500",
    },
    row: {
      alignItems: "center",
      flexDirection: "row",
      gap: 12,
      paddingVertical: 18,
    },
    rowCopy: { flex: 1, gap: 5 },
    separator: {
      borderTopColor: theme.border,
      borderTopWidth: StyleSheet.hairlineWidth,
    },
    tile: {
      alignItems: "center",
      borderRadius: 11,
      height: 36,
      justifyContent: "center",
      width: 36,
    },
    title: {
      color: theme.ink,
      fontSize: 16,
      fontWeight: "600",
      lineHeight: 22,
    },
  });

  return styles;
};

const appearanceStyles = {
  dark: createStyles("dark"),
  light: createStyles("light"),
};

const StorageExplanation = () => {
  const styles = appearanceStyles[useColorScheme() ?? "light"];

  return (
    <View style={styles.explanation}>
      <Text style={styles.detail}>{healthStoragePurpose.wording}</Text>
      <Text style={styles.detail}>
        Native source access and AI processing require separate decisions. This
        choice enables neither.
      </Text>
      <Text style={styles.detail}>
        Withdrawing permission does not erase existing records. It stops new
        storage and edits, and hides retained records. To remove a check-in,
        return to Today, select its day and choose Remove check-in. Removal
        remains available while storage is off.
      </Text>
    </View>
  );
};

const SettingsSummary = ({
  state,
}: {
  state: Extract<CompanionSettingsState, { kind: "ready" }>;
}) => {
  const [explanationExpanded, setExplanationExpanded] = useState(false);
  const colorScheme = useColorScheme() ?? "light";
  const styles = appearanceStyles[colorScheme];
  const theme = gloupsThemes[colorScheme];
  const { focus, storage } = state.settings;
  let decision = "No storage decision recorded.";

  if (storage !== null) {
    decision = storage.granted
      ? "Health-record storage is allowed."
      : "Health-record storage is off.";
  }

  return (
    <View style={styles.content}>
      {state.notice !== null && (
        <Text accessibilityLiveRegion="polite" style={styles.detail}>
          {state.notice === "saved"
            ? "Settings saved."
            : "Save confirmed. Current settings are shown below."}
        </Text>
      )}
      <View style={styles.group}>
        <View style={styles.row}>
          <View
            style={[
              styles.tile,
              {
                backgroundColor:
                  colorScheme === "light"
                    ? `${gloupsColors.sleepLilac}40`
                    : theme.accentSurface,
              },
            ]}
          >
            <CompanionIcon color={theme.ink} name="focus" size={20} />
          </View>
          <View style={styles.rowCopy}>
            <Text accessibilityRole="header" style={styles.title}>
              Wellness focus
            </Text>
            <Text style={styles.detail}>
              {focus === null ? "No focus selected." : focusLabels[focus]}
            </Text>
            <Text style={styles.label}>
              Optional. Applies to future companion suggestions.
            </Text>
          </View>
        </View>
        <View style={[styles.row, styles.separator]}>
          <View
            style={[
              styles.tile,
              {
                backgroundColor:
                  colorScheme === "light"
                    ? gloupsColors.heroSky
                    : theme.accentSurface,
              },
            ]}
          >
            <CompanionIcon color={theme.ink} name="shield" size={20} />
          </View>
          <View style={styles.rowCopy}>
            <Text accessibilityRole="header" style={styles.title}>
              Health-record storage
            </Text>
            <Text style={styles.detail} testID="storage-decision">
              {decision}
            </Text>
            {storage !== null && (
              <Text style={styles.label} testID="storage-decision-time">
                Decision recorded{" "}
                {new Date(storage.decidedAt).toLocaleString(undefined, {
                  dateStyle: "medium",
                  timeStyle: "long",
                })}
                .
              </Text>
            )}
          </View>
        </View>
      </View>
      <View>
        <Pressable
          accessibilityLabel="About health-record storage"
          accessibilityRole="button"
          accessibilityState={{ expanded: explanationExpanded }}
          onPress={() => setExplanationExpanded((value) => !value)}
          style={({ pressed }) => [
            styles.privacyAction,
            { opacity: pressed ? 0.6 : 1 },
          ]}
        >
          <Text style={styles.privacyLabel}>About health-record storage</Text>
          <View
            style={{
              transform: [{ rotate: explanationExpanded ? "90deg" : "0deg" }],
            }}
          >
            <CompanionIcon color={theme.protein} name="next" size={17} />
          </View>
        </Pressable>
        {explanationExpanded && <StorageExplanation />}
      </View>
    </View>
  );
};

export const CompanionSettingsScreen = ({
  settings,
}: {
  settings: ReturnType<typeof useCompanionSettings>;
}) => {
  const { state } = settings;
  const colorScheme = useColorScheme() ?? "light";
  const styles = appearanceStyles[colorScheme];
  const theme = gloupsThemes[colorScheme];
  let content;
  let actions: SettingsAction[] = [];

  switch (state.kind) {
    case "loading": {
      content = (
        <>
          <ActivityIndicator
            accessibilityLabel="Loading your settings"
            color={theme.muted}
          />
          <Text accessibilityLiveRegion="polite" style={styles.detail}>
            Loading your settings. Today remains available.
          </Text>
        </>
      );
      break;
    }

    case "unavailable": {
      content = (
        <Text accessibilityLiveRegion="polite" style={styles.detail}>
          We could not load your settings. Check your connection and reload. You
          can still use Today and the fictional companion.
        </Text>
      );
      actions = [
        {
          label: "Reload settings",
          onPress: () => {
            void settings.reload();
          },
        },
      ];
      break;
    }

    case "ready": {
      const { storage } = state.settings;
      content = <SettingsSummary state={state} />;
      actions = [
        {
          label:
            storage === null
              ? "Set up focus and storage"
              : "Change focus and storage",
          onPress: settings.beginDraft,
        },
      ];
      break;
    }

    case "draft": {
      if (state.draft.kind === "focus") {
        content = (
          <>
            <Text accessibilityRole="header" style={styles.title}>
              Step 1 of 2. Choose an optional focus
            </Text>
            <Text style={styles.detail}>
              What would you like help with? You can skip this and change it
              later. No body measurements are needed.
            </Text>
            <Text accessibilityLiveRegion="polite" style={styles.detail}>
              {state.draft.focus === null
                ? "No focus selected."
                : `Selected focus is ${focusLabels[state.draft.focus]}.`}
            </Text>
          </>
        );
        actions = focusOptions.map((focus) => ({
          label: focusLabels[focus],
          onPress: () => settings.selectFocus(focus),
          variant: state.draft.focus === focus ? "filled" : "outlined",
        }));
        actions.push(
          { label: "Continue to storage", onPress: settings.continueToStorage },
          {
            label: "Skip focus",
            onPress: settings.skipFocus,
            variant: "outlined",
          },
          {
            label: "Cancel changes",
            onPress: settings.cancelDraft,
            variant: "text",
          }
        );
      } else {
        content = (
          <>
            <Text accessibilityRole="header" style={styles.title}>
              Step 2 of 2. Health-record storage
            </Text>
            <Text style={styles.detail}>
              {state.draft.focus === null
                ? "Your focus will remain unset."
                : `Your focus will be ${focusLabels[state.draft.focus]}.`}
            </Text>
            <StorageExplanation />
            <Text style={styles.detail}>
              Declining leaves your account, Today and the fictional companion
              available. This setup collects no health records.
            </Text>
            {state.issue !== null && (
              <Text accessibilityLiveRegion="polite" style={styles.detail}>
                {state.issue === "rate-limited"
                  ? "Please wait a moment before trying this choice again."
                  : "The API did not accept this change. Cancel and reload settings before trying again."}
              </Text>
            )}
          </>
        );
        actions = [
          {
            label: "Allow health-record storage",
            onPress: () => {
              void settings.save(true);
            },
          },
          {
            label: state.settings.storage?.granted
              ? "Withdraw health-record storage"
              : "Decline health-record storage",
            onPress: () => {
              void settings.save(false);
            },
            variant: "outlined",
          },
          {
            label: "Back to focus",
            onPress: settings.editFocus,
            variant: "text",
          },
          {
            label: "Cancel changes",
            onPress: settings.cancelDraft,
            variant: "text",
          },
        ];
      }

      break;
    }

    case "submitting": {
      const label =
        state.phase === "submit"
          ? "Saving your settings"
          : "Checking current settings";

      content = (
        <>
          <ActivityIndicator accessibilityLabel={label} color={theme.muted} />
          <Text accessibilityLiveRegion="polite" style={styles.detail}>
            {label}. You can return to Today while this finishes.
          </Text>
        </>
      );
      break;
    }

    case "uncertain": {
      content = (
        <Text accessibilityLiveRegion="polite" style={styles.detail}>
          {state.outcome === "committed"
            ? "Your save was accepted, but current settings could not be refreshed."
            : "We could not confirm your save. It may have been accepted."}{" "}
          Check the same request before making another change.
        </Text>
      );
      actions = [
        {
          label: "Check save and retry",
          onPress: () => {
            void settings.retry();
          },
        },
      ];
      break;
    }

    case "conflict": {
      content = (
        <Text accessibilityLiveRegion="polite" style={styles.detail}>
          Your settings changed before this save. Reload current settings before
          making another change.
        </Text>
      );
      actions = [
        {
          label: "Reload current settings",
          onPress: () => {
            void settings.reload();
          },
        },
      ];
      break;
    }

    default: {
      const exhaustive: never = state;

      return exhaustive;
    }
  }

  return (
    <View style={styles.content}>
      {content}
      {actions.length > 0 && (
        <Host
          colorScheme={colorScheme}
          ignoreSafeArea="all"
          matchContents={{ vertical: true }}
          seedColor={theme.accent}
          style={styles.action}
        >
          <Column spacing={8} style={styles.action}>
            {actions.map(({ label, onPress, variant }) => (
              <Button
                {...buttonLabel(label)}
                key={label}
                onPress={onPress}
                style={styles.button}
                variant={variant ?? "filled"}
              >
                <CompanionActionLabel
                  color={
                    variant === undefined || variant === "filled"
                      ? theme.background
                      : theme.ink
                  }
                >
                  {label}
                </CompanionActionLabel>
              </Button>
            ))}
          </Column>
        </Host>
      )}
    </View>
  );
};
