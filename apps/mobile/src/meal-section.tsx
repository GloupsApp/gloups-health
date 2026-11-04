import type { Meal, MealDayView } from "@gloups/contracts";
import {
  GloupsCard,
  gloupsThemes,
  Host,
  TextInput,
  useNativeState,
} from "@gloups/ui";
import { randomUUID } from "expo-crypto";
import { useMemo, useState } from "react";
import {
  Alert,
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
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { resolveObservationTime } from "./check-in-observation-time";
import type { ObservationTimeResolution } from "./check-in-observation-time";
import { localDay } from "./day-selection";
import type { DaySelection } from "./day-selection";
import {
  MealNutritionFields,
  MealNutritionTotals,
  nutritionDraft,
  parseNutrition,
} from "./meal-nutrition-fields";
import type { NutritionDraft } from "./meal-nutrition-fields";
import { useMealDay } from "./use-meal-day";

const styles = StyleSheet.create({
  action: {
    alignSelf: "flex-start",
    justifyContent: "center",
    minHeight: 44,
    paddingHorizontal: 4,
  },
  actions: {
    alignItems: "center",
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 12,
  },
  body: { gap: 8 },
  card: { gap: 12, padding: 16 },
  entry: { borderTopWidth: StyleSheet.hairlineWidth, gap: 4, paddingTop: 12 },
  input: {
    borderRadius: 12,
    borderWidth: 1,
    padding: 12,
    width: "100%" as const,
  },
  label: { fontSize: 15, fontWeight: "600" },
  modal: { flex: 1 },
  modalContent: { gap: 16, padding: 20 },
  title: { fontSize: 17, fontWeight: "600" },
});

const keyboardBehavior = Platform.OS === "ios" ? "padding" : undefined;

const clockLabel = (instant: Date, timeZone: string) =>
  new Intl.DateTimeFormat("en-GB", {
    hour: "2-digit",
    hourCycle: "h23",
    minute: "2-digit",
    timeZone,
  }).format(instant);

const MealAction = ({
  label,
  disabled = false,
  onPress,
}: {
  label: string;
  disabled?: boolean;
  onPress: () => void;
}) => {
  const theme = gloupsThemes[useColorScheme() ?? "light"];

  return (
    <Pressable
      accessibilityRole="button"
      disabled={disabled}
      onPress={onPress}
      style={styles.action}
    >
      <Text
        style={[
          styles.label,
          { color: disabled ? theme.muted : theme.protein },
        ]}
      >
        {label}
      </Text>
    </Pressable>
  );
};

const MealChangeStatus = ({
  canDismiss,
  diary,
  onClose,
}: {
  canDismiss: boolean;
  diary: ReturnType<typeof useMealDay>;
  onClose: () => void;
}) => {
  const theme = gloupsThemes[useColorScheme() ?? "light"];
  const { busy, error, pending } = diary;

  return (
    <>
      {busy && (
        <Text accessibilityLiveRegion="polite" style={{ color: theme.ink }}>
          Saving change…
        </Text>
      )}
      {error && (
        <Text accessibilityLiveRegion="polite" style={{ color: theme.ink }}>
          {error}
        </Text>
      )}
      {pending !== null && !busy && (
        <View style={styles.actions}>
          <MealAction
            label="Retry meal change"
            onPress={async () => {
              if (await diary.submit(pending)) {
                onClose();
              }
            }}
          />
          {canDismiss && <MealAction label="Dismiss" onPress={onClose} />}
        </View>
      )}
    </>
  );
};

const MealTimingNotice = ({
  editable,
  onChoose,
  resolution,
  selectedAt,
}: {
  editable: boolean;
  onChoose: (instant: string) => void;
  resolution: ObservationTimeResolution;
  selectedAt: string | null;
}) => {
  const theme = gloupsThemes[useColorScheme() ?? "light"];

  return (
    <>
      {resolution.kind === "gap" && (
        <Text accessibilityLiveRegion="polite" style={{ color: theme.ink }}>
          This time was skipped by a clock change. Choose another time.
        </Text>
      )}
      {resolution.kind === "ambiguous" && (
        <View style={styles.body}>
          <Text style={{ color: theme.ink }}>
            This time occurred twice. Choose its offset.
          </Text>
          {resolution.choices.map((choice) => (
            <MealAction
              disabled={!editable}
              key={choice.observedAt}
              label={
                choice.observedAt === selectedAt
                  ? `Selected ${choice.offset}`
                  : `Use ${choice.offset}`
              }
              onPress={() => onChoose(choice.observedAt)}
            />
          ))}
        </View>
      )}
    </>
  );
};

const MealNutritionEditor = ({
  draft,
  editable,
  onChange,
}: {
  draft: NutritionDraft | null;
  editable: boolean;
  onChange: (draft: NutritionDraft | null) => void;
}) => {
  const theme = gloupsThemes[useColorScheme() ?? "light"];

  if (draft === null) {
    return (
      <MealAction
        disabled={!editable}
        label="Add portion or nutrition"
        onPress={() => onChange(nutritionDraft())}
      />
    );
  }

  return (
    <View style={styles.body}>
      <MealNutritionFields
        draft={draft}
        editable={editable}
        onChange={onChange}
      />
      {parseNutrition(draft).kind === "invalid" && (
        <Text accessibilityLiveRegion="polite" style={{ color: theme.ink }}>
          Check the amounts. Label values need both an amount eaten and an
          amount on the label.
        </Text>
      )}
      <MealAction
        disabled={!editable}
        label="Clear portion and nutrition"
        onPress={() => onChange(null)}
      />
    </View>
  );
};

const MealEditor = ({
  meal,
  selection,
  diary,
  onClose,
}: {
  meal: Meal | null;
  selection: DaySelection;
  diary: ReturnType<typeof useMealDay>;
  onClose: () => void;
}) => {
  const timeZone = meal?.timeZone ?? selection.timeZone;

  const [draft, setDraft] = useState(() => {
    const now = new Date();
    const instant = meal ? new Date(meal.consumedAt) : now;

    const clock =
      meal || localDay(now, timeZone).date === selection.date
        ? clockLabel(instant, timeZone)
        : "";

    return {
      clock,
      details: meal?.details ?? "",
      name: meal?.name ?? "",
      selectedAt: meal?.consumedAt ?? null,
    };
  });

  const [nutrition, setNutrition] = useState(() =>
    meal?.nutrition ? nutritionDraft(meal.nutrition) : null
  );

  const parsedNutrition = parseNutrition(nutrition);
  const name = useNativeState(draft.name);
  const details = useNativeState(draft.details);
  const time = useNativeState(draft.clock);
  const colorScheme = useColorScheme() ?? "light";
  const theme = gloupsThemes[colorScheme];
  const { busy, pending, view } = diary;
  const insets = useSafeAreaInsets();

  const resolution = useMemo(
    () =>
      resolveObservationTime({
        date: selection.date,
        localTime: draft.clock,
        timeZone,
      }),
    [draft.clock, selection.date, timeZone]
  );

  const consumedAt =
    resolution.kind === "unique"
      ? (draft.selectedAt ?? resolution.choice.observedAt)
      : draft.selectedAt;

  const currentMeal = view?.mealDay.meals.find((item) => item.id === meal?.id);
  const changed = meal !== null && currentMeal?.revision !== meal.revision;
  const editable = !busy && pending === null;

  const handleSave = async () => {
    if (
      view === null ||
      consumedAt === null ||
      changed ||
      parsedNutrition.kind === "invalid"
    ) {
      return;
    }

    Keyboard.dismiss();

    const entry = {
      calendarDate: selection.date,
      consumedAt,
      details: draft.details.trim() || null,
      expectedSettingsRevision: view.settings.revision,
      name: draft.name.trim(),
      nutrition: parsedNutrition.value,
      requestId: randomUUID(),
      timeZone,
    };

    const saved = await diary.submit(
      meal === null
        ? { ...entry, kind: "create_meal" }
        : {
            ...entry,
            expectedMealRevision: meal.revision,
            kind: "edit_meal",
            mealId: meal.id,
          }
    );

    if (saved) {
      onClose();
    }
  };

  const fields = [
    {
      handleChange: (value: string) =>
        setDraft((next) => ({ ...next, name: value })),
      label: "Meal name",
      limit: 100,
      value: name,
    },
    {
      handleChange: (value: string) =>
        setDraft((next) => ({ ...next, details: value })),
      label: "Details (optional)",
      limit: 500,
      value: details,
    },
    {
      handleChange: (value: string) =>
        setDraft((next) => ({ ...next, clock: value, selectedAt: null })),
      label: "Time eaten (HH:MM)",
      limit: 5,
      value: time,
    },
  ];

  return (
    <Modal
      animationType="slide"
      onRequestClose={() => {
        if (!busy) {
          onClose();
        }
      }}
    >
      <KeyboardAvoidingView
        behavior={keyboardBehavior}
        style={[styles.modal, { backgroundColor: theme.surface }]}
        testID="meal-draft"
      >
        <ScrollView
          contentContainerStyle={[
            styles.modalContent,
            { paddingBottom: 20 + insets.bottom, paddingTop: 20 + insets.top },
          ]}
          keyboardDismissMode="interactive"
          keyboardShouldPersistTaps="handled"
        >
          <Text
            accessibilityRole="header"
            style={[styles.title, { color: theme.ink }]}
          >
            {meal ? "Edit meal" : "What did you eat?"}
          </Text>
          <Text style={{ color: theme.muted }}>
            {selection.date} · {timeZone}
          </Text>
          {fields.map((field) => (
            <Host
              colorScheme={colorScheme}
              key={field.label}
              matchContents={{ vertical: true }}
            >
              <TextInput
                accessibilityLabel={field.label}
                editable={editable}
                maxLength={field.limit}
                onChangeText={field.handleChange}
                onSubmitEditing={() => Keyboard.dismiss()}
                placeholder={field.label}
                placeholderTextColor={theme.muted}
                returnKeyType="done"
                style={{ ...styles.input, borderColor: theme.border }}
                textStyle={{ color: theme.ink }}
                value={field.value}
              />
            </Host>
          ))}
          <MealTimingNotice
            editable={editable}
            onChoose={(selectedAt) =>
              setDraft((next) => ({ ...next, selectedAt }))
            }
            resolution={resolution}
            selectedAt={draft.selectedAt}
          />
          <MealNutritionEditor
            draft={nutrition}
            editable={editable}
            onChange={setNutrition}
          />
          {changed && (
            <Text accessibilityLiveRegion="polite" style={{ color: theme.ink }}>
              This meal changed. Close the draft and reopen the latest version.
            </Text>
          )}
          <View style={styles.actions}>
            <MealAction
              disabled={
                !editable ||
                !view?.settings.storage?.granted ||
                changed ||
                !draft.name.trim() ||
                parsedNutrition.kind === "invalid" ||
                consumedAt === null
              }
              label="Save meal"
              onPress={handleSave}
            />
            <MealAction disabled={busy} label="Close draft" onPress={onClose} />
          </View>
          <MealChangeStatus
            canDismiss={false}
            diary={diary}
            onClose={onClose}
          />
        </ScrollView>
      </KeyboardAvoidingView>
    </Modal>
  );
};

const MealList = ({
  day,
  onEdit,
  onRemove,
  showActions,
}: {
  day: MealDayView["mealDay"];
  onEdit: (meal: Meal) => void;
  onRemove: (meal: Meal) => void;
  showActions: boolean;
}) => {
  const theme = gloupsThemes[useColorScheme() ?? "light"];
  const { meals } = day;

  return (
    <>
      {meals.map((meal) => (
        <View
          key={meal.id}
          style={[styles.entry, { borderTopColor: theme.border }]}
          testID="meal-entry"
        >
          <Text style={[styles.label, { color: theme.ink }]}>{meal.name}</Text>
          <Text style={{ color: theme.muted }}>
            {clockLabel(new Date(meal.consumedAt), meal.timeZone)} ·{" "}
            {meal.timeZone} · Manual entry
          </Text>
          {meal.details && (
            <Text style={{ color: theme.ink }}>{meal.details}</Text>
          )}
          {showActions && (
            <View style={styles.actions}>
              <MealAction
                label={`Edit ${meal.name}`}
                onPress={() => onEdit(meal)}
              />
              <MealAction
                label={`Remove ${meal.name}`}
                onPress={() => onRemove(meal)}
              />
            </View>
          )}
        </View>
      ))}
      {day.nutrition && (
        <MealNutritionTotals
          mealNames={new Map(meals.map(({ id, name }) => [id, name]))}
          summary={day.nutrition}
        />
      )}
    </>
  );
};

export const MealSection = ({
  accountId,
  selection,
  onAuthenticationRequired,
  onChanged,
}: {
  selection: DaySelection;
  accountId: string;
  onAuthenticationRequired: () => void;
  onChanged: () => void;
}) => {
  const diary = useMealDay(
    accountId,
    selection.date,
    onAuthenticationRequired,
    onChanged
  );

  const [editor, setEditor] = useState<{ meal: Meal | null } | null>(null);
  const theme = gloupsThemes[useColorScheme() ?? "light"];
  const { loadFailed, pending, view } = diary;

  const showActions = editor === null && pending === null;
  const canRecord = view?.settings.storage?.granted === true;

  const close = () => {
    setEditor(null);
    diary.clearError();
  };

  const remove = (meal: Meal) => {
    Alert.alert("Remove meal?", "This removes the meal from your diary.", [
      { style: "cancel", text: "Cancel" },
      {
        onPress: () => {
          void diary.submit({
            calendarDate: selection.date,
            expectedMealRevision: meal.revision,
            kind: "delete_meal",
            mealId: meal.id,
            requestId: randomUUID(),
          });
        },
        style: "destructive",
        text: "Remove",
      },
    ]);
  };

  return (
    <GloupsCard style={styles.card}>
      <Text
        accessibilityRole="header"
        style={[styles.title, { color: theme.ink }]}
      >
        Meals
      </Text>
      {view === null && (
        <Text style={{ color: theme.muted }}>
          {loadFailed ? "Couldn't load meals." : "Loading meals…"}
        </Text>
      )}
      {loadFailed && (
        <MealAction label="Reload meals" onPress={() => diary.retryLoad()} />
      )}
      {view !== null && !canRecord && (
        <Text style={{ color: theme.muted }}>
          Allow health record storage in Settings to keep a meal diary.
        </Text>
      )}
      {canRecord && view.mealDay.meals.length === 0 && (
        <Text style={{ color: theme.muted }}>
          No meals recorded for this day.
        </Text>
      )}
      {view !== null && (
        <MealList
          day={view.mealDay}
          onEdit={(meal) => setEditor({ meal })}
          onRemove={remove}
          showActions={showActions}
        />
      )}
      {editor !== null && (view === null || canRecord) && (
        <MealEditor
          diary={diary}
          meal={editor.meal}
          onClose={close}
          selection={selection}
        />
      )}
      {canRecord && showActions && (
        <MealAction
          label="Add a meal"
          onPress={() => setEditor({ meal: null })}
        />
      )}
      {editor === null && (
        <MealChangeStatus canDismiss diary={diary} onClose={close} />
      )}
    </GloupsCard>
  );
};
