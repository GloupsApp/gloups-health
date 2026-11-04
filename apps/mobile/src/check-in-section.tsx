import type {
  CheckIn,
  CheckInRating,
  CompanionDayView,
} from "@gloups/contracts";
import {
  Button,
  Column,
  gloupsCardThemes,
  gloupsColors,
  gloupsThemes,
  Host,
  TextInput,
  useNativeState,
} from "@gloups/ui";
import type { ButtonProps, GloupsColorScheme, TextInputRef } from "@gloups/ui";
import { useRef, useState } from "react";
import {
  ActivityIndicator,
  Keyboard,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  useColorScheme,
  View,
} from "react-native";
import type { ScrollViewInstance, ViewInstance } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { buttonLabel } from "./button-label";
import {
  canBeginCheckIn,
  canEditCheckIn,
  canRemoveCheckIn,
  canSaveCheckIn,
  checkInObservedAt,
} from "./check-in-store";
import type { CheckInDraft, CheckInState } from "./check-in-store";
import { CompanionActionLabel } from "./companion-action-label";
import { CompanionIcon } from "./companion-icon";
import { dayLabel } from "./day-selection";
import type { DaySelection } from "./day-selection";
import { useCheckIn } from "./use-check-in";

const ratings = [1, 2, 3, 4, 5] as const;
const editorBodyBottomGap = 20;

type EditorState = Extract<
  CheckInState,
  { kind: "draft" | "edit-draft" | "confirming-removal" }
>;

type CheckInAction = Pick<ButtonProps, "variant"> & {
  label: string;
  onPress: () => void;
};

type CheckInPanelFocusHandler = (focus: {
  panel: ViewInstance | null;
  focused: boolean;
}) => void;

const createStyles = (colorScheme: GloupsColorScheme) => {
  const theme = gloupsThemes[colorScheme];
  const cardTheme = gloupsCardThemes[colorScheme];

  const styles = StyleSheet.create({
    action: { alignSelf: "stretch", width: "100%" as const },
    badge: {
      backgroundColor: theme.accentSurface,
      borderRadius: 20,
      color: theme.ink,
      fontSize: 12,
      fontWeight: "500",
      paddingHorizontal: 10,
      paddingVertical: 6,
    },
    button: { width: "100%" as const },
    card: {
      backgroundColor: cardTheme.background,
      borderRadius: 24,
      gap: 18,
      padding: 20,
    },
    cardHeader: {
      alignItems: "center",
      flexDirection: "row",
      flexWrap: "wrap",
      gap: 12,
      justifyContent: "space-between",
    },
    cardIdentity: { alignItems: "center", flexDirection: "row", gap: 10 },
    content: { gap: 14 },
    date: { color: theme.muted, fontSize: 13, lineHeight: 20 },
    detail: { color: theme.muted, fontSize: 14, lineHeight: 21 },
    detailsAction: {
      alignItems: "center",
      flexDirection: "row",
      gap: 8,
      justifyContent: "space-between",
      minHeight: 44,
      minWidth: 44,
      paddingVertical: 10,
    },
    detailsLabel: { color: theme.protein, fontSize: 14, fontWeight: "500" },
    divider: {
      borderTopColor: theme.border,
      borderTopWidth: 1,
      paddingTop: 16,
    },
    editor: {
      backgroundColor: theme.surface,
      borderTopLeftRadius: 28,
      borderTopRightRadius: 28,
      flex: 1,
      overflow: "hidden",
    },
    editorBody: {
      gap: 20,
      paddingBottom: editorBodyBottomGap,
      paddingHorizontal: 20,
    },
    editorHeader: {
      alignItems: "center",
      flexDirection: "row",
      gap: 8,
      paddingHorizontal: 16,
      paddingVertical: 8,
    },
    editorTitle: {
      color: theme.ink,
      flex: 1,
      fontSize: 17,
      fontWeight: "600",
      textAlign: "center",
    },
    endpoints: {
      flexDirection: "row",
      gap: 16,
      justifyContent: "space-between",
    },
    footer: {
      backgroundColor: theme.surface,
      borderTopColor: theme.border,
      borderTopWidth: StyleSheet.hairlineWidth,
      gap: 10,
      paddingHorizontal: 20,
      paddingTop: 12,
    },
    footerHint: { color: theme.muted, fontSize: 12, textAlign: "center" },
    form: { gap: 18 },
    headerActions: { alignItems: "center", flexDirection: "row", gap: 4 },
    headerPlaceholder: { width: 44 },
    heading: {
      color: theme.ink,
      fontSize: 27,
      fontWeight: "700",
      letterSpacing: -0.6,
      lineHeight: 33,
    },
    iconButton: {
      alignItems: "center",
      backgroundColor: theme.accentSurface,
      borderRadius: 22,
      height: 44,
      justifyContent: "center",
      width: 44,
    },
    input: {
      backgroundColor: cardTheme.background,
      borderColor: theme.muted,
      borderRadius: 12,
      borderWidth: 1,
      padding: 12,
      width: "100%" as const,
    },
    note: { color: theme.ink, fontSize: 15, lineHeight: 22 },
    noteCounter: { color: theme.muted, fontSize: 12, textAlign: "right" },
    notePanel: {
      backgroundColor: cardTheme.background,
      borderRadius: 18,
      gap: 8,
      padding: 16,
    },
    noteToggle: {
      alignItems: "center",
      backgroundColor: cardTheme.background,
      borderRadius: 16,
      flexDirection: "row",
      gap: 10,
      minHeight: 56,
      padding: 16,
    },
    optional: { color: theme.muted, flex: 1, fontSize: 13, textAlign: "right" },
    rating: {
      alignItems: "center",
      borderRadius: 14,
      borderWidth: 1,
      flex: 1,
      justifyContent: "center",
      minHeight: 52,
      minWidth: 44,
      paddingVertical: 10,
    },
    ratingGroup: { gap: 11 },
    ratingHeader: {
      alignItems: "center",
      flexDirection: "row",
      flexWrap: "wrap",
      gap: 8,
      justifyContent: "space-between",
    },
    ratingNumber: { fontSize: 20, fontWeight: "600" },
    ratingRow: { flexDirection: "row", gap: 8 },
    ratings: {
      backgroundColor: cardTheme.background,
      borderRadius: 20,
      gap: 20,
      padding: 16,
    },
    score: {
      backgroundColor: theme.accentSurface,
      borderRadius: 16,
      flex: 1,
      gap: 8,
      minWidth: 110,
      padding: 16,
    },
    scoreCaption: { color: theme.muted, fontSize: 13 },
    scoreNumber: { color: theme.ink, fontSize: 28, fontWeight: "600" },
    scores: { flexDirection: "row", flexWrap: "wrap", gap: 12 },
    scrim: { backgroundColor: `${gloupsColors.charcoal}66`, flex: 1 },
    small: { color: theme.muted, fontSize: 12, lineHeight: 18 },
    tile: {
      alignItems: "center",
      backgroundColor:
        colorScheme === "light" ? gloupsColors.heroSky : theme.accentSurface,
      borderRadius: 11,
      height: 34,
      justifyContent: "center",
      width: 34,
    },
    title: { color: theme.ink, fontSize: 17, fontWeight: "600" },
  });

  return styles;
};

const appearanceStyles = {
  dark: createStyles("dark"),
  light: createStyles("light"),
};

const observationLabel = (observedAt: string, timeZone: string) =>
  `${new Intl.DateTimeFormat(undefined, {
    dateStyle: "medium",
    timeStyle: "long",
    timeZone,
  }).format(new Date(observedAt))} · ${timeZone}`;

const CheckInProvenance = ({ checkIn }: { checkIn: CheckIn }) => {
  const styles = appearanceStyles[useColorScheme() ?? "light"];

  return (
    <View style={styles.content}>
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
};

const RecordingDetails = ({ checkIn }: { checkIn: CheckIn }) => {
  const [expanded, setExpanded] = useState(false);
  const colorScheme = useColorScheme() ?? "light";
  const styles = appearanceStyles[colorScheme];
  const theme = gloupsThemes[colorScheme];

  return (
    <View>
      <Pressable
        accessibilityLabel="Recording details"
        accessibilityRole="button"
        accessibilityState={{ expanded }}
        onPress={() => setExpanded((value) => !value)}
        style={({ pressed }) => [
          styles.detailsAction,
          { opacity: pressed ? 0.6 : 1 },
        ]}
      >
        <Text style={styles.detailsLabel}>Recording details</Text>
        <View style={{ transform: [{ rotate: expanded ? "90deg" : "0deg" }] }}>
          <CompanionIcon color={theme.protein} name="next" size={17} />
        </View>
      </Pressable>
      {expanded && <CheckInProvenance checkIn={checkIn} />}
    </View>
  );
};

const CheckInSummary = ({ view }: { view: CompanionDayView }) => {
  const styles = appearanceStyles[useColorScheme() ?? "light"];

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
        <View style={styles.content}>
          <Text style={styles.heading}>How are you feeling?</Text>
          <Text style={styles.detail} testID="check-in-empty">
            No check-in is saved for this day.
          </Text>
        </View>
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
          <View style={styles.scores}>
            <View
              accessibilityLabel={`Energy ${checkIn.energy} of 5.`}
              accessible
              style={styles.score}
              testID="check-in-energy"
            >
              <Text style={styles.scoreCaption}>Energy</Text>
              <Text style={styles.scoreNumber}>
                {checkIn.energy}
                <Text style={styles.detail}> / 5</Text>
              </Text>
            </View>
            <View
              accessibilityLabel={`Mood ${checkIn.mood} of 5.`}
              accessible
              style={styles.score}
              testID="check-in-mood"
            >
              <Text style={styles.scoreCaption}>Mood</Text>
              <Text style={styles.scoreNumber}>
                {checkIn.mood}
                <Text style={styles.detail}> / 5</Text>
              </Text>
            </View>
          </View>
          {checkIn.note !== undefined && (
            <Text style={styles.note} testID="check-in-note">
              {checkIn.note}
            </Text>
          )}
          <RecordingDetails checkIn={checkIn} />
        </View>
      );
    }

    default: {
      const exhaustive: never = day;

      return exhaustive;
    }
  }
};

const RatingGroup = ({
  label,
  value,
  onSelect,
}: {
  label: "Energy" | "Mood";
  value: CheckInRating | null;
  onSelect: (rating: CheckInRating) => void;
}) => {
  const [focused, setFocused] = useState<CheckInRating | null>(null);
  const colorScheme = useColorScheme() ?? "light";
  const styles = appearanceStyles[colorScheme];
  const theme = gloupsThemes[colorScheme];

  return (
    <View style={styles.ratingGroup}>
      <View style={styles.ratingHeader}>
        <Text accessibilityRole="header" style={styles.title}>
          {label}
        </Text>
        <Text accessibilityLiveRegion="polite" style={styles.small}>
          {value === null ? "Choose a rating" : `${value} of 5 selected`}
        </Text>
      </View>
      <View style={styles.ratingRow}>
        {ratings.map((rating) => (
          <Pressable
            accessibilityLabel={`${label} ${rating} of 5`}
            accessibilityRole="button"
            accessibilityState={{ selected: value === rating }}
            key={rating}
            onBlur={() => setFocused(null)}
            onFocus={() => setFocused(rating)}
            onPress={() => onSelect(rating)}
            style={({ pressed }) => [
              styles.rating,
              {
                backgroundColor:
                  value === rating ? theme.accent : theme.surface,
                borderColor:
                  value === rating || focused === rating
                    ? theme.accent
                    : theme.border,
                borderWidth: value === rating || focused === rating ? 2 : 1,
                opacity: pressed ? 0.65 : 1,
              },
            ]}
          >
            <Text
              style={[
                styles.ratingNumber,
                { color: value === rating ? theme.background : theme.ink },
              ]}
            >
              {rating}
            </Text>
          </Pressable>
        ))}
      </View>
      <View style={styles.endpoints}>
        <Text style={styles.small}>Very low</Text>
        <Text style={styles.small}>
          {label === "Energy" ? "High" : "Very good"}
        </Text>
      </View>
    </View>
  );
};

const CheckInObservationFields = ({
  draft,
  checkIn,
  onPanelFocusChange,
  selection,
}: {
  draft: CheckInDraft;
  checkIn: ReturnType<typeof useCheckIn>;
  onPanelFocusChange: CheckInPanelFocusHandler;
  selection: DaySelection;
}) => {
  const time = useNativeState(
    draft.observation.kind === "historical" ? draft.observation.localTime : ""
  );

  const colorScheme = useColorScheme() ?? "light";
  const styles = appearanceStyles[colorScheme];
  const theme = gloupsThemes[colorScheme];
  const observedAt = checkInObservedAt(draft);
  const observationInputPanel = useRef<ViewInstance>(null);

  return (
    <View style={[styles.content, styles.divider]}>
      <Text accessibilityRole="header" style={styles.title}>
        Observation time
      </Text>
      {draft.observation.kind === "current" ? (
        <Text style={styles.small}>
          The actual time was captured when you opened this check-in.
        </Text>
      ) : (
        <>
          <Text style={styles.detail}>
            Enter the time you observed this on {selection.date} in{" "}
            {selection.timeZone}. Use 24-hour HH:MM.
          </Text>
          <View ref={observationInputPanel}>
            <Host
              colorScheme={colorScheme}
              ignoreSafeArea="all"
              matchContents={{ vertical: true }}
              seedColor={theme.accent}
              style={styles.action}
            >
              <TextInput
                accessibilityLabel="Observation time in HH:MM"
                autoCapitalize="none"
                autoCorrect={false}
                keyboardType="numbers-and-punctuation"
                maxLength={5}
                onBlur={() =>
                  onPanelFocusChange({
                    focused: false,
                    panel: observationInputPanel.current,
                  })
                }
                onChangeText={(value) => checkIn.setLocalTime(value)}
                onFocus={() =>
                  onPanelFocusChange({
                    focused: true,
                    panel: observationInputPanel.current,
                  })
                }
                onSubmitEditing={() => Keyboard.dismiss()}
                placeholder="HH:MM"
                placeholderTextColor={theme.muted}
                returnKeyType="done"
                style={styles.input}
                testID="check-in-observation-time-input"
                textStyle={{ color: theme.ink }}
                value={time}
              />
            </Host>
          </View>
          {draft.observation.resolution.kind === "ambiguous" && (
            <Host
              colorScheme={colorScheme}
              ignoreSafeArea="all"
              matchContents={{ vertical: true }}
              seedColor={theme.accent}
              style={styles.action}
            >
              <Column spacing={8} style={styles.action}>
                {draft.observation.resolution.choices.map((choice) => {
                  const selected =
                    draft.observation.kind === "historical" &&
                    draft.observation.selectedAt === choice.observedAt;

                  const label = `Use ${choice.offset}`;

                  return (
                    <Button
                      {...buttonLabel(label)}
                      key={choice.observedAt}
                      onPress={() =>
                        checkIn.chooseObservation(choice.observedAt)
                      }
                      style={styles.button}
                      variant={selected ? "filled" : "outlined"}
                    >
                      <CompanionActionLabel
                        color={selected ? theme.background : theme.ink}
                      >
                        {label}
                      </CompanionActionLabel>
                    </Button>
                  );
                })}
              </Column>
            </Host>
          )}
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
          style={styles.small}
          testID="check-in-draft-observed-at"
        >
          Observation {observationLabel(observedAt, selection.timeZone)}.
        </Text>
      )}
    </View>
  );
};

const CheckInDraftForm = ({
  state,
  checkIn,
  onPanelFocusChange,
  selection,
}: {
  state: Extract<CheckInState, { kind: "draft" | "edit-draft" }>;
  checkIn: ReturnType<typeof useCheckIn>;
  onPanelFocusChange: CheckInPanelFocusHandler;
  selection: DaySelection;
}) => {
  const { draft } = state;
  const note = useNativeState(draft.note);
  const noteInput = useRef<TextInputRef>(null);
  const notePanel = useRef<ViewInstance>(null);
  const [noteExpanded, setNoteExpanded] = useState(draft.note !== "");
  const colorScheme = useColorScheme() ?? "light";
  const styles = appearanceStyles[colorScheme];
  const theme = gloupsThemes[colorScheme];

  return (
    <View style={styles.form}>
      <View style={styles.content}>
        <Text accessibilityRole="header" style={styles.heading}>
          How are you feeling?
        </Text>
        <Text style={styles.detail}>
          {state.kind === "draft"
            ? "Choose energy and mood. Nothing is saved until you confirm."
            : "Your energy, mood and note change only when you save."}
        </Text>
      </View>
      <View style={styles.ratings}>
        <RatingGroup
          label="Energy"
          onSelect={(rating) => checkIn.selectRating("energy", rating)}
          value={draft.energy}
        />
        <View style={styles.divider}>
          <RatingGroup
            label="Mood"
            onSelect={(rating) => checkIn.selectRating("mood", rating)}
            value={draft.mood}
          />
        </View>
      </View>
      {noteExpanded ? (
        <View
          ref={notePanel}
          style={styles.notePanel}
          testID="check-in-note-panel"
        >
          <View style={styles.ratingHeader}>
            <Text style={styles.title}>Optional note</Text>
            <Pressable
              accessibilityLabel="Done with note"
              accessibilityRole="button"
              onPress={() => {
                noteInput.current?.blur();
                Keyboard.dismiss();
              }}
              style={({ pressed }) => [
                styles.detailsAction,
                { opacity: pressed ? 0.6 : 1 },
              ]}
            >
              <Text style={styles.detailsLabel}>Done</Text>
            </Pressable>
          </View>
          <Host
            colorScheme={colorScheme}
            ignoreSafeArea="all"
            matchContents={{ vertical: true }}
            seedColor={theme.accent}
            style={styles.action}
          >
            <TextInput
              accessibilityLabel="Optional check-in note"
              maxLength={500}
              multiline
              numberOfLines={4}
              onBlur={() =>
                onPanelFocusChange({ focused: false, panel: notePanel.current })
              }
              onChangeText={(value) => checkIn.setNote(value)}
              onFocus={() =>
                onPanelFocusChange({ focused: true, panel: notePanel.current })
              }
              placeholder="Anything you want to remember"
              placeholderTextColor={theme.muted}
              ref={noteInput}
              style={styles.input}
              testID="check-in-note-input"
              textStyle={{ color: theme.ink }}
              value={note}
            />
          </Host>
          <Text style={styles.noteCounter}>
            {draft.note.length} / 500 characters
          </Text>
        </View>
      ) : (
        <Pressable
          accessibilityLabel="Add a note"
          accessibilityRole="button"
          accessibilityState={{ expanded: false }}
          onPress={() => setNoteExpanded(true)}
          style={({ pressed }) => [
            styles.noteToggle,
            { opacity: pressed ? 0.6 : 1 },
          ]}
        >
          <CompanionIcon color={theme.ink} name="plus" size={19} />
          <Text style={styles.detail}>Add a note</Text>
          <Text style={styles.optional}>Optional</Text>
        </Pressable>
      )}
      {state.kind === "draft" ? (
        <CheckInObservationFields
          checkIn={checkIn}
          draft={state.draft}
          onPanelFocusChange={onPanelFocusChange}
          selection={selection}
        />
      ) : (
        <View style={styles.content} testID="check-in-edit-draft">
          <Text style={styles.small}>
            The original observation time, timezone and recording time stay
            unchanged when you edit this check-in.
          </Text>
          <RecordingDetails checkIn={state.day.checkIn} />
        </View>
      )}
    </View>
  );
};

const CheckInActions = ({
  actions,
  disabled,
  seedColor,
}: {
  actions: CheckInAction[];
  disabled: boolean;
  seedColor: string;
}) => {
  const colorScheme = useColorScheme() ?? "light";
  const styles = appearanceStyles[colorScheme];
  const theme = gloupsThemes[colorScheme];

  return (
    <Host
      colorScheme={colorScheme}
      ignoreSafeArea="all"
      matchContents={{ vertical: true }}
      seedColor={seedColor}
      style={styles.action}
    >
      <Column spacing={8} style={styles.action}>
        {actions.map(({ label, onPress, variant }) => (
          <Button
            {...buttonLabel(label)}
            disabled={disabled}
            key={label}
            onPress={onPress}
            style={styles.button}
            variant={variant ?? "filled"}
          >
            <CompanionActionLabel
              color={
                variant === "outlined" || variant === "text" || disabled
                  ? theme.ink
                  : theme.background
              }
            >
              {label}
            </CompanionActionLabel>
          </Button>
        ))}
      </Column>
    </Host>
  );
};

const CheckInEditor = ({
  state,
  checkIn,
  selection,
}: {
  state: EditorState;
  checkIn: ReturnType<typeof useCheckIn>;
  selection: DaySelection;
}) => {
  const colorScheme = useColorScheme() ?? "light";
  const styles = appearanceStyles[colorScheme];
  const theme = gloupsThemes[colorScheme];
  const insets = useSafeAreaInsets();
  const scrollView = useRef<ScrollViewInstance>(null);
  const focusedPanel = useRef<ViewInstance | null>(null);
  const bodyHeight = useRef(0);
  const scrollOffset = useRef(0);

  const revealFocusedPanel = () => {
    const scroll = scrollView.current;
    const panel = focusedPanel.current;
    const content = scroll?.getInnerViewRef();

    if (!(scroll && panel && content) || bodyHeight.current === 0) {
      return;
    }

    panel.measureLayout(content, (_x, y, _width, height) => {
      if (focusedPanel.current !== panel) {
        return;
      }

      const offset = scrollOffset.current;
      const viewportHeight = bodyHeight.current;
      const visibleExtent = height + editorBodyBottomGap;

      const nextOffset =
        visibleExtent > viewportHeight || y < offset
          ? y
          : Math.max(offset, y + visibleExtent - viewportHeight);

      if (nextOffset !== offset) {
        scroll.scrollTo({ animated: true, y: nextOffset });
      }
    });
  };

  const onPanelFocusChange: CheckInPanelFocusHandler = ({ panel, focused }) => {
    if (focused) {
      focusedPanel.current = panel;
      revealFocusedPanel();
    } else if (focusedPanel.current === panel) {
      focusedPanel.current = null;
    }
  };

  const removing = state.kind === "confirming-removal";
  const cancel = removing ? checkIn.cancelRemoval : checkIn.cancelDraft;
  let closeLabel = "Close removal confirmation";
  let title;
  let content;
  let actions: CheckInAction[];
  let disabled = false;
  let hint = "";

  switch (state.kind) {
    case "draft":
    case "edit-draft": {
      title = state.kind === "draft" ? "Daily check-in" : "Edit check-in";
      closeLabel =
        state.kind === "draft" ? "Cancel check-in" : "Cancel changes";
      content = (
        <CheckInDraftForm
          checkIn={checkIn}
          onPanelFocusChange={onPanelFocusChange}
          selection={selection}
          state={state}
        />
      );
      disabled =
        state.kind === "draft"
          ? !canSaveCheckIn(state.draft)
          : state.draft.note.length > 500;
      hint = disabled
        ? "Choose both ratings and a valid observation time."
        : "A note is optional. Save when you are ready.";
      actions = [
        {
          label: state.kind === "draft" ? "Save check-in" : "Save changes",
          onPress: () => {
            if (state.kind === "draft") {
              void checkIn.save();
            } else {
              void checkIn.saveChanges();
            }
          },
        },
      ];
      break;
    }

    case "confirming-removal": {
      title = "Remove check-in";
      content = (
        <View style={styles.content} testID="check-in-removal-confirmation">
          <Text accessibilityRole="header" style={styles.heading}>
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
        },
        { label: "Cancel removal", onPress: cancel, variant: "outlined" },
      ];
      break;
    }

    default: {
      const exhaustive: never = state;

      return exhaustive;
    }
  }

  return (
    <Modal
      animationType="slide"
      onRequestClose={cancel}
      statusBarTranslucent
      transparent
      visible
    >
      <KeyboardAvoidingView
        behavior={Platform.OS === "ios" ? "padding" : "height"}
        style={styles.scrim}
      >
        <View
          accessibilityViewIsModal
          style={[styles.editor, { marginTop: insets.top + 8 }]}
        >
          <View style={styles.editorHeader}>
            <Pressable
              accessibilityLabel={closeLabel}
              accessibilityRole="button"
              onPress={cancel}
              style={({ pressed }) => [
                styles.iconButton,
                { opacity: pressed ? 0.6 : 1 },
              ]}
            >
              <CompanionIcon color={theme.ink} name="close" size={19} />
            </Pressable>
            <Text accessibilityRole="header" style={styles.editorTitle}>
              {title}
            </Text>
            <View style={styles.headerPlaceholder} />
          </View>
          <ScrollView
            contentContainerStyle={styles.editorBody}
            keyboardDismissMode="interactive"
            keyboardShouldPersistTaps="handled"
            onContentSizeChange={revealFocusedPanel}
            onKeyboardDidShow={revealFocusedPanel}
            onLayout={(event) => {
              bodyHeight.current = event.nativeEvent.layout.height;
              revealFocusedPanel();
            }}
            onScroll={(event) => {
              scrollOffset.current = event.nativeEvent.contentOffset.y;
            }}
            ref={scrollView}
            scrollEventThrottle={16}
          >
            <Text style={styles.date}>
              {dayLabel(selection)} · {selection.timeZone}
            </Text>
            {content}
          </ScrollView>
          <View
            style={[
              styles.footer,
              { paddingBottom: Math.max(insets.bottom, 16) },
            ]}
            testID="check-in-editor-actions"
          >
            {hint !== "" && <Text style={styles.footerHint}>{hint}</Text>}
            <CheckInActions
              actions={actions}
              disabled={disabled}
              seedColor={removing ? theme.danger : theme.accent}
            />
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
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

const checkInStatus = (view: CompanionDayView) => {
  if (view.settings.storage === null) {
    return "Not set up";
  }

  if (!view.settings.storage.granted) {
    return "Storage off";
  }

  switch (view.day.state) {
    case "recorded": {
      return "Saved";
    }

    case "empty": {
      return "Not saved";
    }

    case "restricted": {
      return "Hidden";
    }

    default: {
      const exhaustive: never = view.day;

      return exhaustive;
    }
  }
};

const availableCheckInActions = ({
  view,
  today,
  checkIn,
}: {
  view: CompanionDayView;
  today: DaySelection;
  checkIn: ReturnType<typeof useCheckIn>;
}): CheckInAction[] => {
  const actions: CheckInAction[] = [];

  if (canBeginCheckIn(view, today)) {
    actions.push({ label: "Add a check-in", onPress: checkIn.beginDraft });
  }

  if (canEditCheckIn(view)) {
    actions.push({ label: "Edit check-in", onPress: checkIn.beginEdit });
  }

  if (canRemoveCheckIn(view)) {
    actions.push({
      label: "Remove check-in",
      onPress: checkIn.beginRemoval,
      variant: "outlined",
    });
  }

  return actions;
};

const editorStatuses = {
  "confirming-removal": "Review removal",
  draft: "Draft",
  "edit-draft": "Editing",
} satisfies Record<EditorState["kind"], string>;

export const CheckInSection = ({
  selection,
  onAuthenticationRequired,
  onChanged,
  today,
}: {
  selection: DaySelection;
  onAuthenticationRequired: () => void;
  onChanged: () => void;
  today: DaySelection;
}) => {
  const checkIn = useCheckIn(selection, onAuthenticationRequired, onChanged);
  const { state } = checkIn;
  const colorScheme = useColorScheme() ?? "light";
  const styles = appearanceStyles[colorScheme];
  const theme = gloupsThemes[colorScheme];
  let content;
  let editor: EditorState | null = null;
  let status = "";
  let reload: (() => void) | undefined;
  let actions: CheckInAction[] = [];

  switch (state.kind) {
    case "loading": {
      status = "Loading";
      content = (
        <>
          <ActivityIndicator
            accessibilityLabel="Loading your check-in"
            color={theme.muted}
          />
          <Text accessibilityLiveRegion="polite" style={styles.detail}>
            Loading this day and current storage permission.
          </Text>
        </>
      );
      break;
    }

    case "unavailable": {
      status = "Unavailable";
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
      status = checkInStatus(state.view);
      reload = () => {
        void checkIn.reload();
      };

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

      actions = availableCheckInActions({ checkIn, today, view: state.view });
      break;
    }

    case "draft":
    case "edit-draft":
    case "confirming-removal": {
      editor = state;
      status = editorStatuses[state.kind];
      content = (
        <Text style={styles.detail}>Nothing changes until you confirm.</Text>
      );
      break;
    }

    case "submitting": {
      status = "Checking";

      const label =
        state.phase === "submit"
          ? requestLabels[state.command.kind].submitting
          : "Checking your request and current day";

      content = (
        <>
          <ActivityIndicator accessibilityLabel={label} color={theme.muted} />
          <Text accessibilityLiveRegion="polite" style={styles.detail}>
            {label}. Current day information will appear after confirmation.
          </Text>
        </>
      );
      break;
    }

    case "uncertain": {
      status = "Needs confirmation";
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
      status = "Changed";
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
    <>
      <View style={styles.card}>
        <View style={styles.cardHeader}>
          <View style={styles.cardIdentity}>
            <View style={styles.tile}>
              <CompanionIcon color={theme.ink} name="checkIn" size={19} />
            </View>
            <Text accessibilityRole="header" style={styles.title}>
              Daily check-in
            </Text>
          </View>
          <View style={styles.headerActions}>
            <Text style={styles.badge}>{status}</Text>
            {reload !== undefined && (
              <Pressable
                accessibilityLabel="Reload check-in"
                accessibilityRole="button"
                onPress={reload}
                style={({ pressed }) => [
                  styles.iconButton,
                  {
                    backgroundColor: "transparent",
                    opacity: pressed ? 0.6 : 1,
                  },
                ]}
              >
                <CompanionIcon color={theme.muted} name="reload" size={19} />
              </Pressable>
            )}
          </View>
        </View>
        {content}
        {actions.length > 0 && (
          <CheckInActions
            actions={actions}
            disabled={false}
            seedColor={theme.accent}
          />
        )}
      </View>
      {editor !== null && (
        <CheckInEditor checkIn={checkIn} selection={selection} state={editor} />
      )}
    </>
  );
};
