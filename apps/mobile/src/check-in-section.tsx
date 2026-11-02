import type { CompanionDayView } from "@gloups/contracts";
import {
  Button,
  colors,
  Column,
  gloupsThemes,
  Host,
  TextInput,
  useNativeState,
} from "@gloups/ui";
import type { ButtonProps } from "@gloups/ui";
import { ActivityIndicator, StyleSheet, Text, View } from "react-native";

import { buttonLabel } from "./button-label";
import {
  canBeginCheckIn,
  canSaveCheckIn,
  checkInObservedAt,
} from "./check-in-store";
import type { CheckInState } from "./check-in-store";
import type { DaySelection } from "./day-selection";
import { useCheckIn } from "./use-check-in";

const ratings = [1, 2, 3, 4, 5] as const;

const styles = StyleSheet.create({
  action: { alignSelf: "stretch", width: "100%" as const },
  button: { paddingVertical: 12, width: "100%" as const },
  card: {
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderRadius: 16,
    borderWidth: 1,
    gap: 12,
    padding: 20,
  },
  content: { gap: 12 },
  detail: { color: colors.text, fontSize: 16, lineHeight: 24 },
  input: {
    borderColor: colors.border,
    borderRadius: 8,
    borderWidth: 1,
    padding: 12,
    width: "100%" as const,
  },
  title: { color: colors.text, fontSize: 20, fontWeight: "600" },
});

const observationLabel = (observedAt: string, timeZone: string) =>
  `${new Intl.DateTimeFormat(undefined, {
    dateStyle: "medium",
    timeStyle: "long",
    timeZone,
  }).format(new Date(observedAt))} · ${timeZone}`;

const CheckInSummary = ({ view }: { view: CompanionDayView }) => {
  if (view.settings.storage?.granted !== true) {
    return (
      <Text style={styles.detail} testID="check-in-storage-required">
        {view.settings.storage === null
          ? "Choose whether to allow health-record storage in Settings before adding a check-in."
          : "Health-record storage is off. Retained check-ins stay hidden. You can review your choice in Settings."}
      </Text>
    );
  }

  const { day } = view;

  switch (day.state) {
    case "empty": {
      return (
        <Text style={styles.detail} testID="check-in-empty">
          No check-in has been saved for this day.
        </Text>
      );
    }

    case "restricted": {
      return (
        <Text style={styles.detail}>
          This day is currently hidden. Reload to check current storage
          permission.
        </Text>
      );
    }

    case "recorded": {
      const { checkIn } = day;

      return (
        <View style={styles.content} testID="check-in-record">
          <Text style={styles.detail} testID="check-in-energy">
            Energy {checkIn.energy} of 5.
          </Text>
          <Text style={styles.detail} testID="check-in-mood">
            Mood {checkIn.mood} of 5.
          </Text>
          {checkIn.note !== undefined && (
            <Text style={styles.detail} testID="check-in-note">
              {checkIn.note}
            </Text>
          )}
          <Text style={styles.detail} testID="check-in-observed-at">
            Observed {observationLabel(checkIn.observedAt, checkIn.timeZone)}.
          </Text>
          <Text style={styles.detail} testID="check-in-recorded-at">
            Originally saved {observationLabel(checkIn.recordedAt, "UTC")}.
          </Text>
          {checkIn.updatedAt !== checkIn.recordedAt && (
            <Text style={styles.detail} testID="check-in-updated-at">
              Last updated {observationLabel(checkIn.updatedAt, "UTC")}.
            </Text>
          )}
        </View>
      );
    }

    default: {
      const exhaustive: never = day;

      return exhaustive;
    }
  }
};

const CheckInDraftForm = ({
  state,
  checkIn,
  selection,
}: {
  state: Extract<CheckInState, { kind: "draft" }>;
  checkIn: ReturnType<typeof useCheckIn>;
  selection: DaySelection;
}) => {
  const { draft } = state;
  const note = useNativeState(draft.note);

  const time = useNativeState(
    draft.observation.kind === "historical" ? draft.observation.localTime : ""
  );

  const observedAt = checkInObservedAt(draft);

  return (
    <View style={styles.content}>
      <Text style={styles.detail}>
        Choose energy and mood for {selection.date}. Nothing is saved until you
        confirm below.
      </Text>
      <Text accessibilityRole="header" style={styles.title}>
        Energy
      </Text>
      <Text style={styles.detail}>
        1 means very low energy. 5 means high energy.
      </Text>
      <Text accessibilityLiveRegion="polite" style={styles.detail}>
        {draft.energy === null
          ? "Choose an energy rating."
          : `Energy selected ${draft.energy} of 5.`}
      </Text>
      <Host
        colorScheme="light"
        ignoreSafeArea="all"
        matchContents={{ vertical: true }}
        seedColor={gloupsThemes.light.accent}
        style={styles.action}
      >
        <Column spacing={8} style={styles.action}>
          {ratings.map((rating) => (
            <Button
              {...buttonLabel(`Energy ${rating} of 5`)}
              key={rating}
              onPress={() => checkIn.selectRating("energy", rating)}
              style={styles.button}
              variant={draft.energy === rating ? "filled" : "outlined"}
            />
          ))}
        </Column>
      </Host>
      <Text accessibilityRole="header" style={styles.title}>
        Mood
      </Text>
      <Text style={styles.detail}>
        1 means very low mood. 5 means very good mood.
      </Text>
      <Text accessibilityLiveRegion="polite" style={styles.detail}>
        {draft.mood === null
          ? "Choose a mood rating."
          : `Mood selected ${draft.mood} of 5.`}
      </Text>
      <Host
        colorScheme="light"
        ignoreSafeArea="all"
        matchContents={{ vertical: true }}
        seedColor={gloupsThemes.light.accent}
        style={styles.action}
      >
        <Column spacing={8} style={styles.action}>
          {ratings.map((rating) => (
            <Button
              {...buttonLabel(`Mood ${rating} of 5`)}
              key={rating}
              onPress={() => checkIn.selectRating("mood", rating)}
              style={styles.button}
              variant={draft.mood === rating ? "filled" : "outlined"}
            />
          ))}
        </Column>
      </Host>
      <Text accessibilityRole="header" style={styles.title}>
        Observation time
      </Text>
      {draft.observation.kind === "current" ? (
        <Text style={styles.detail}>
          The actual time was captured when you opened this check-in.
        </Text>
      ) : (
        <>
          <Text style={styles.detail}>
            Enter the time you observed this on {selection.date} in{" "}
            {selection.timeZone}. Use 24-hour HH:MM.
          </Text>
          <Host
            colorScheme="light"
            ignoreSafeArea="all"
            matchContents={{ vertical: true }}
            seedColor={gloupsThemes.light.accent}
            style={styles.action}
          >
            <Column spacing={8} style={styles.action}>
              <TextInput
                accessibilityLabel="Observation time in HH:MM"
                autoCapitalize="none"
                autoCorrect={false}
                keyboardType="numbers-and-punctuation"
                maxLength={5}
                onChangeText={(value) => checkIn.setLocalTime(value)}
                placeholder="HH:MM"
                style={styles.input}
                testID="check-in-observation-time-input"
                textStyle={{ color: colors.text }}
                value={time}
              />
              {draft.observation.resolution.kind === "ambiguous" &&
                draft.observation.resolution.choices.map((choice) => (
                  <Button
                    {...buttonLabel(`Use ${choice.offset}`)}
                    key={choice.observedAt}
                    onPress={() => checkIn.chooseObservation(choice.observedAt)}
                    style={styles.button}
                    variant={
                      draft.observation.kind === "historical" &&
                      draft.observation.selectedAt === choice.observedAt
                        ? "filled"
                        : "outlined"
                    }
                  />
                ))}
            </Column>
          </Host>
          {draft.observation.resolution.kind === "gap" && (
            <Text accessibilityLiveRegion="polite" style={styles.detail}>
              This local time does not exist in the selected timezone because
              the clock moved forward. Choose a real observation time.
            </Text>
          )}
          {draft.observation.resolution.kind === "ambiguous" && (
            <Text accessibilityLiveRegion="polite" style={styles.detail}>
              This local time occurs twice. Choose the UTC offset you observed.
            </Text>
          )}
          {draft.observation.resolution.kind === "invalid" &&
            draft.observation.localTime !== "" && (
              <Text accessibilityLiveRegion="polite" style={styles.detail}>
                Enter a valid 24-hour time in HH:MM format.
              </Text>
            )}
        </>
      )}
      {observedAt !== null && (
        <Text
          accessibilityLiveRegion="polite"
          style={styles.detail}
          testID="check-in-draft-observed-at"
        >
          Observation {observationLabel(observedAt, selection.timeZone)}.
        </Text>
      )}
      <Text accessibilityRole="header" style={styles.title}>
        Optional note
      </Text>
      <Text style={styles.detail}>
        Up to 500 characters. You can leave it blank.
      </Text>
      <Host
        colorScheme="light"
        ignoreSafeArea="all"
        matchContents={{ vertical: true }}
        seedColor={gloupsThemes.light.accent}
        style={styles.action}
      >
        <Column spacing={8} style={styles.action}>
          <TextInput
            accessibilityLabel="Optional check-in note"
            maxLength={500}
            multiline
            numberOfLines={3}
            onChangeText={(value) => checkIn.setNote(value)}
            placeholder="Anything you want to remember"
            style={styles.input}
            testID="check-in-note-input"
            textStyle={{ color: colors.text }}
            value={note}
          />
          <Button
            {...buttonLabel("Save check-in")}
            disabled={!canSaveCheckIn(draft)}
            onPress={() => {
              void checkIn.save();
            }}
            style={styles.button}
          />
          <Button
            {...buttonLabel("Cancel check-in")}
            onPress={() => checkIn.cancelDraft()}
            style={styles.button}
            variant="text"
          />
        </Column>
      </Host>
    </View>
  );
};

type CheckInAction = Pick<ButtonProps, "variant"> & {
  label: string;
  onPress: () => void;
};

const conflictMessages = {
  changed:
    "This day or your settings changed before the save. Reload the current day before starting again.",
  "rate-limited":
    "Please wait a moment, then reload the current day before trying again.",
  rejected:
    "The check-in was not accepted. Reload the current day before starting again.",
  storage:
    "Storage permission changed before the save. Reload the current day and review your choice in Settings.",
} satisfies Record<
  Extract<CheckInState, { kind: "conflict" }>["reason"],
  string
>;

export const CheckInSection = ({
  selection,
  onAuthenticationRequired,
  today,
}: {
  selection: DaySelection;
  onAuthenticationRequired: () => void;
  today: DaySelection;
}) => {
  const checkIn = useCheckIn(selection, onAuthenticationRequired);
  const { state } = checkIn;
  let content;
  let actions: CheckInAction[] = [];

  switch (state.kind) {
    case "loading": {
      content = (
        <>
          <ActivityIndicator accessibilityLabel="Loading your check-in" />
          <Text accessibilityLiveRegion="polite" style={styles.detail}>
            Loading this day and current storage permission.
          </Text>
        </>
      );
      break;
    }

    case "unavailable": {
      content = (
        <Text accessibilityLiveRegion="polite" style={styles.detail}>
          We could not load this check-in. Check your connection and reload.
        </Text>
      );
      actions = [
        {
          label: "Reload check-in",
          onPress: () => {
            void checkIn.reload();
          },
        },
      ];
      break;
    }

    case "ready":
    case "committed": {
      const future = selection.date > today.date;

      const recorded =
        state.view.settings.storage?.granted === true &&
        state.view.day.state === "recorded";

      content = (
        <>
          {state.kind === "committed" && (
            <Text accessibilityLiveRegion="polite" style={styles.detail}>
              {recorded && state.notice === "saved"
                ? "Check-in saved."
                : "Save confirmed. Current day information is shown below."}
            </Text>
          )}
          <CheckInSummary view={state.view} />
          {future && state.view.day.state === "empty" && (
            <Text style={styles.detail}>
              Check-ins can be added on Today or an earlier day.
            </Text>
          )}
        </>
      );

      if (canBeginCheckIn(state.view, today)) {
        actions.push({ label: "Add a check-in", onPress: checkIn.beginDraft });
      }

      actions.push({
        label: "Reload check-in",
        onPress: () => {
          void checkIn.reload();
        },
        variant: "text",
      });
      break;
    }

    case "draft": {
      content = (
        <CheckInDraftForm
          checkIn={checkIn}
          selection={selection}
          state={state}
        />
      );
      break;
    }

    case "submitting": {
      const label =
        state.phase === "submit"
          ? "Saving your check-in"
          : "Checking your save and current day";

      content = (
        <>
          <ActivityIndicator accessibilityLabel={label} />
          <Text accessibilityLiveRegion="polite" style={styles.detail}>
            {label}. The saved check-in will appear after confirmation.
          </Text>
        </>
      );
      break;
    }

    case "uncertain": {
      content = (
        <Text accessibilityLiveRegion="polite" style={styles.detail}>
          {state.outcome === "committed"
            ? "Your save was accepted, but the current day could not be refreshed."
            : "We could not confirm your save. It may have been accepted."}{" "}
          Check this save before adding another check-in.
        </Text>
      );
      actions = [
        {
          label: "Check save and retry",
          onPress: () => {
            void checkIn.retry();
          },
        },
      ];
      break;
    }

    case "conflict": {
      content = (
        <Text accessibilityLiveRegion="polite" style={styles.detail}>
          {conflictMessages[state.reason]}
        </Text>
      );
      actions = [
        {
          label: "Reload current day",
          onPress: () => {
            void checkIn.reload();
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
    <View style={styles.card}>
      <Text accessibilityRole="header" style={styles.title}>
        How you feel
      </Text>
      {content}
      {actions.length > 0 && (
        <Host
          colorScheme="light"
          ignoreSafeArea="all"
          matchContents={{ vertical: true }}
          seedColor={gloupsThemes.light.accent}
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
              />
            ))}
          </Column>
        </Host>
      )}
    </View>
  );
};
