import type { CheckIn, CompanionDayView } from "@gloups/contracts";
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
  canEditCheckIn,
  canRemoveCheckIn,
  canSaveCheckIn,
  checkInObservedAt,
} from "./check-in-store";
import type { CheckInDraft, CheckInState } from "./check-in-store";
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

const CheckInProvenance = ({ checkIn }: { checkIn: CheckIn }) => (
  <>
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
  </>
);

const CheckInSummary = ({ view }: { view: CompanionDayView }) => {
  if (view.settings.storage?.granted !== true) {
    const retained = view.day.state === "restricted" && view.day.retained;

    let message =
      "Health-record storage is off. No check-in is retained for this day. You can review your choice in Settings.";

    if (retained) {
      message =
        "Health-record storage is off. A check-in is retained for this day and its details are hidden. You can remove it here or review your choice in Settings.";
    } else if (view.settings.storage === null) {
      message =
        "Choose whether to allow health-record storage in Settings before adding a check-in.";
    }

    return (
      <Text style={styles.detail} testID="check-in-storage-required">
        {message}
      </Text>
    );
  }

  const { day } = view;

  switch (day.state) {
    case "empty": {
      return (
        <Text style={styles.detail} testID="check-in-empty">
          No check-in is saved for this day.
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
          <CheckInProvenance checkIn={checkIn} />
        </View>
      );
    }

    default: {
      const exhaustive: never = day;

      return exhaustive;
    }
  }
};

const CheckInObservationFields = ({
  draft,
  checkIn,
  selection,
}: {
  draft: CheckInDraft;
  checkIn: ReturnType<typeof useCheckIn>;
  selection: DaySelection;
}) => {
  const time = useNativeState(
    draft.observation.kind === "historical" ? draft.observation.localTime : ""
  );

  const observedAt = checkInObservedAt(draft);

  return (
    <>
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
    </>
  );
};

const CheckInDraftForm = ({
  state,
  checkIn,
  selection,
}: {
  state: Extract<CheckInState, { kind: "draft" | "edit-draft" }>;
  checkIn: ReturnType<typeof useCheckIn>;
  selection: DaySelection;
}) => {
  const { draft } = state;
  const note = useNativeState(draft.note);

  return (
    <View style={styles.content}>
      <Text style={styles.detail}>
        {state.kind === "draft"
          ? `Choose energy and mood for ${selection.date}. Nothing is saved until you confirm below.`
          : `Edit energy, mood or the note for ${selection.date}. Nothing changes until you save below.`}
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
      {state.kind === "draft" ? (
        <CheckInObservationFields
          checkIn={checkIn}
          draft={state.draft}
          selection={selection}
        />
      ) : (
        <View style={styles.content} testID="check-in-edit-draft">
          <Text style={styles.detail}>
            The original observation time, timezone and recording time stay
            unchanged when you edit this check-in.
          </Text>
          <CheckInProvenance checkIn={state.day.checkIn} />
        </View>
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
            {...buttonLabel(
              state.kind === "draft" ? "Save check-in" : "Save changes"
            )}
            disabled={
              state.kind === "draft"
                ? !canSaveCheckIn(state.draft)
                : state.draft.note.length > 500
            }
            onPress={() => {
              if (state.kind === "draft") {
                void checkIn.save();
              } else {
                void checkIn.saveChanges();
              }
            }}
            style={styles.button}
          />
          <Button
            {...buttonLabel(
              state.kind === "draft" ? "Cancel check-in" : "Cancel changes"
            )}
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
    "This day or your settings changed before this request. Reload the current day before starting again.",
  "rate-limited":
    "Please wait a moment, then reload the current day before trying again.",
  rejected:
    "The check-in was not accepted. Reload the current day before starting again.",
  storage:
    "Storage permission changed before this request. Reload the current day and review your choice in Settings.",
} satisfies Record<
  Extract<CheckInState, { kind: "conflict" }>["reason"],
  string
>;

const commitMessages = {
  reconciled: "Request confirmed. Current day information is shown below.",
  removed: "Check-in removed.",
  saved: "Check-in saved.",
  updated: "Check-in updated.",
} satisfies Record<
  Extract<CheckInState, { kind: "committed" }>["notice"],
  string
>;

const requestLabels = {
  create_check_in: {
    retry: "Check save and retry",
    submitting: "Saving your check-in",
  },
  delete_check_in: {
    retry: "Check removal and retry",
    submitting: "Removing your check-in",
  },
  edit_check_in: {
    retry: "Check save and retry",
    submitting: "Saving your changes",
  },
} satisfies Record<
  Extract<CheckInState, { kind: "submitting" }>["command"]["kind"],
  { retry: string; submitting: string }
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

      content = (
        <>
          {state.kind === "committed" && (
            <Text
              accessibilityLiveRegion="polite"
              style={styles.detail}
              testID="check-in-commit-notice"
            >
              {commitMessages[state.notice]}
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

      if (canEditCheckIn(state.view)) {
        actions.push({ label: "Edit check-in", onPress: checkIn.beginEdit });
      }

      if (canRemoveCheckIn(state.view)) {
        actions.push({
          label: "Remove check-in",
          onPress: checkIn.beginRemoval,
          variant: "outlined",
        });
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

    case "draft":
    case "edit-draft": {
      content = (
        <CheckInDraftForm
          checkIn={checkIn}
          selection={selection}
          state={state}
        />
      );
      break;
    }

    case "confirming-removal": {
      content = (
        <View style={styles.content} testID="check-in-removal-confirmation">
          <Text accessibilityRole="header" style={styles.title}>
            Remove this check-in?
          </Text>
          <Text style={styles.detail}>
            This permanently removes the energy, mood, note and observation
            details for {selection.date}. Nothing is removed until you confirm.
          </Text>
          <Text style={styles.detail}>
            You can add a new check-in for this day later if storage is allowed.
          </Text>
        </View>
      );
      actions = [
        {
          label: "Confirm removal",
          onPress: () => {
            void checkIn.confirmRemoval();
          },
          variant: "outlined",
        },
        {
          label: "Cancel removal",
          onPress: checkIn.cancelRemoval,
          variant: "text",
        },
      ];
      break;
    }

    case "submitting": {
      const label =
        state.phase === "submit"
          ? requestLabels[state.command.kind].submitting
          : "Checking your request and current day";

      content = (
        <>
          <ActivityIndicator accessibilityLabel={label} />
          <Text accessibilityLiveRegion="polite" style={styles.detail}>
            {label}. Current day information will appear after confirmation.
          </Text>
        </>
      );
      break;
    }

    case "uncertain": {
      content = (
        <Text accessibilityLiveRegion="polite" style={styles.detail}>
          {state.outcome === "committed"
            ? "Your request was accepted, but the current day could not be refreshed."
            : "We could not confirm this request. It may have been accepted."}{" "}
          Check this request before making another change.
        </Text>
      );
      actions = [
        {
          label: requestLabels[state.command.kind].retry,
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
