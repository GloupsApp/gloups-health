import type { WeightEntry } from "@gloups/contracts";
import type { TFunction } from "i18next";
import { memo, useCallback, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import ReanimatedSwipeable from "react-native-gesture-handler/ReanimatedSwipeable";

import { BottomSheet } from "@/components/bottom-sheet";
import { Button } from "@/components/button";
import { NumberField } from "@/components/number-field";
import { showToast } from "@/components/toast";
import { formatKg, formatReadingDay } from "@/lib/progress-format";
import { KG_RANGE, useWeightsStore } from "@/store/weights";
import { useTheme } from "@/theme/use-theme";

const PREVIEW = 5;

/** A reading opened in the sheet, and whether it opened on its correction. */
interface PickedWeight {
  weight: WeightEntry;
  correcting: boolean;
}

/** A reading from Santé is corrected there, so its sheet only reads it. */
const sheetTitle = ({ weight, correcting }: PickedWeight, t: TFunction) =>
  correcting && weight.source !== "HEALTH"
    ? t("home.progress.weighIns.correctTitle", {
        date: formatReadingDay(weight.measuredAt, true),
      })
    : t("home.progress.weighIns.title", {
        date: formatReadingDay(weight.measuredAt, true),
        kg: formatKg(weight.kg),
      });

const WeighInRowView = ({
  weight,
  divider,
  onOpen,
  onCorrect,
  onRemove,
}: {
  weight: WeightEntry;
  divider: boolean;
  onOpen: (weight: WeightEntry) => void;
  onCorrect: (weight: WeightEntry) => void;
  onRemove: (weight: WeightEntry) => void;
}) => {
  const theme = useTheme();
  const { t } = useTranslation();
  const manual = weight.source === "MANUAL";

  const actions = useMemo(
    () => [
      { label: t("home.progress.weighIns.correct"), name: "correct" },
      { label: t("common.delete"), name: "delete" },
    ],
    [t]
  );

  const row = (
    <Pressable
      onPress={() => onOpen(weight)}
      accessibilityRole="button"
      accessibilityLabel={t(
        manual
          ? "home.progress.weighIns.rowLabel"
          : "home.progress.weighIns.rowLabelHealth",
        {
          date: formatReadingDay(weight.measuredAt, true),
          kg: formatKg(weight.kg),
        }
      )}
      accessibilityActions={manual ? actions : undefined}
      onAccessibilityAction={(event) => {
        if (event.nativeEvent.actionName === "correct") {
          onCorrect(weight);
        } else if (event.nativeEvent.actionName === "delete") {
          onRemove(weight);
        }
      }}
      style={({ pressed }) => ({
        backgroundColor: pressed ? theme.color.surface : theme.color.card,
        paddingLeft: theme.space.lg,
      })}
    >
      <View
        style={{
          alignItems: "center",
          borderBottomColor: theme.color.line,
          borderBottomWidth: divider ? StyleSheet.hairlineWidth : 0,
          flexDirection: "row",
          gap: theme.space.sm,
          minHeight: 46,
          paddingRight: theme.space.lg,
        }}
      >
        <Text style={[theme.text.body, { color: theme.color.ink, flex: 1 }]}>
          {formatReadingDay(weight.measuredAt)}
        </Text>
        {!manual && (
          <View
            style={{
              backgroundColor: theme.color.surface,
              borderRadius: theme.radius.pill,
              paddingHorizontal: 7,
              paddingVertical: 2,
            }}
          >
            <Text
              style={{
                ...theme.font.bodyHeavy,
                color: theme.color.inkSecondary,
                fontSize: 11,
                lineHeight: 14,
              }}
            >
              {t("home.progress.weighIns.healthBadge")}
            </Text>
          </View>
        )}
        <Text
          style={[theme.text.bodyStrong, { color: theme.color.ink }]}
        >{`${formatKg(weight.kg)}\u00A0kg`}</Text>
      </View>
    </Pressable>
  );

  if (!manual) {
    return row;
  }

  return (
    <ReanimatedSwipeable
      friction={2}
      rightThreshold={40}
      overshootRight={false}
      renderRightActions={(_progress, _translation, swipeable) => (
        <View style={{ flexDirection: "row" }}>
          <Pressable
            onPress={() => {
              swipeable.close();
              onCorrect(weight);
            }}
            accessibilityRole="button"
            accessibilityLabel={t("home.progress.weighIns.correct")}
            style={{
              alignItems: "center",
              backgroundColor: theme.color.inkSecondary,
              justifyContent: "center",
              minWidth: 84,
              paddingHorizontal: theme.space.md,
            }}
          >
            <Text style={[theme.text.meta, { color: theme.color.onPrimary }]}>
              {t("home.progress.weighIns.correct")}
            </Text>
          </Pressable>
          <Pressable
            onPress={() => {
              swipeable.close();
              onRemove(weight);
            }}
            accessibilityRole="button"
            accessibilityLabel={t("common.delete")}
            style={{
              alignItems: "center",
              backgroundColor: theme.color.danger,
              justifyContent: "center",
              minWidth: 88,
              paddingHorizontal: theme.space.md,
            }}
          >
            <Text style={[theme.text.meta, { color: theme.color.onPrimary }]}>
              {t("common.delete")}
            </Text>
          </Pressable>
        </View>
      )}
    >
      {row}
    </ReanimatedSwipeable>
  );
};

const WeighInRow = memo(WeighInRowView);

/** What can be done with one weigh-in: its actions, the correction field, or why Santé keeps it. */
const WeighInSheet = ({
  weight,
  correcting,
  onCorrect,
  onRemove,
  onSave,
}: {
  weight: WeightEntry;
  correcting: boolean;
  onCorrect: (weight: WeightEntry) => void;
  onRemove: (weight: WeightEntry) => void;
  onSave: (weight: WeightEntry, kg: number) => void;
}) => {
  const theme = useTheme();
  const { t } = useTranslation();
  const [kg, setKg] = useState(weight.kg);
  const ready = kg >= KG_RANGE.min && kg <= KG_RANGE.max && kg !== weight.kg;

  if (weight.source === "HEALTH") {
    return (
      <Text style={[theme.text.body, { color: theme.color.inkSecondary }]}>
        {t("home.progress.weighIns.healthSheet")}
      </Text>
    );
  }

  if (correcting) {
    return (
      <>
        <View
          style={{
            alignItems: "center",
            flexDirection: "row",
            gap: theme.space.sm,
          }}
        >
          <NumberField
            value={kg}
            onChange={setKg}
            accessibilityLabel={t("home.progress.weighIn.kgLabel")}
            style={{
              backgroundColor: theme.color.surface,
              borderRadius: theme.radius.tile,
              flex: 1,
              minHeight: 46,
              paddingHorizontal: 14,
              ...theme.font.bodyHeavy,
              color: theme.color.ink,
              fontSize: 17,
            }}
          />
          <Text style={[theme.text.meta, { color: theme.color.inkTertiary }]}>
            kg
          </Text>
        </View>
        <Button
          label={t("common.save")}
          disabled={!ready}
          onPress={() => onSave(weight, kg)}
        />
      </>
    );
  }

  return (
    <>
      <Button
        label={t("home.progress.weighIns.correct")}
        variant="secondary"
        onPress={() => onCorrect(weight)}
      />
      <Button
        label={t("common.delete")}
        variant="danger"
        icon="trash"
        onPress={() => onRemove(weight)}
      />
    </>
  );
};

/**
 * The weigh-ins behind the curve, newest first, drawn as rows of the group that holds them;
 * the ones typed here can be corrected or taken back.
 */
const WeighInsView = () => {
  const theme = useTheme();
  const { t } = useTranslation();
  const weights = useWeightsStore((state) => state.weights);
  const [expanded, setExpanded] = useState(false);

  // Kept while the sheet slides away, so it does not empty under the finger.
  const [picked, setPicked] = useState<PickedWeight | null>(null);

  const [sheetOpen, setSheetOpen] = useState(false);

  const shown = useMemo(
    () => (expanded ? weights : weights.slice(0, PREVIEW)),
    [weights, expanded]
  );

  const fromHealth = useMemo(
    () => weights.some((weight) => weight.source === "HEALTH"),
    [weights]
  );

  const open = useCallback((weight: WeightEntry) => {
    setPicked({ correcting: false, weight });
    setSheetOpen(true);
  }, []);

  const correct = useCallback((weight: WeightEntry) => {
    setPicked({ correcting: true, weight });
    setSheetOpen(true);
  }, []);

  const remove = useCallback(
    (weight: WeightEntry) => {
      setSheetOpen(false);
      const gone = useWeightsStore.getState().remove(weight);
      showToast(t("home.progress.weighIns.removed"), {
        label: t("home.progress.weighIns.undo"),
        // The delete lands first, or it would take the restored entry with it.
        onPress: async () => {
          if (!(await gone)) {
            return;
          }

          if (!(await useWeightsStore.getState().restore(weight))) {
            showToast(t("home.progress.weighIns.notRestored"));
          }
        },
      });
      void gone.then(
        (ok) => ok || showToast(t("home.progress.weighIns.notRemoved"))
      );
    },
    [t]
  );

  const save = useCallback(
    async (weight: WeightEntry, kg: number) => {
      setSheetOpen(false);

      if (!(await useWeightsStore.getState().correct(weight.id, kg))) {
        showToast(t("home.progress.weighIns.notCorrected"));
      }
    },
    [t]
  );

  const more = weights.length > PREVIEW;

  return (
    <View>
      {/* The app has no gesture root of its own; the swipes need one around them. */}
      <GestureHandlerRootView>
        {shown.map((weight, index) => (
          <WeighInRow
            key={weight.id}
            weight={weight}
            divider={more || fromHealth || index < shown.length - 1}
            onOpen={open}
            onCorrect={correct}
            onRemove={remove}
          />
        ))}
      </GestureHandlerRootView>
      {more && (
        <Pressable
          onPress={() => setExpanded((was) => !was)}
          accessibilityRole="button"
          accessibilityLabel={
            expanded
              ? t("home.progress.weighIns.seeFewer")
              : t("home.progress.weighIns.seeAllCount", { n: weights.length })
          }
          accessibilityState={{ expanded }}
          style={({ pressed }) => [
            {
              justifyContent: "center",
              minHeight: 44,
              paddingHorizontal: theme.space.lg,
            },
            pressed && { backgroundColor: theme.color.surface },
          ]}
        >
          <Text style={[theme.text.body, { color: theme.color.accentText }]}>
            {expanded
              ? t("home.progress.weighIns.less")
              : t("home.progress.weighIns.all")}
          </Text>
        </Pressable>
      )}
      {fromHealth && (
        <Text
          style={[
            theme.text.caption,
            {
              color: theme.color.inkSecondary,
              paddingHorizontal: theme.space.lg,
              paddingVertical: 10,
            },
          ]}
        >
          {t("home.progress.weighIns.healthNote")}
        </Text>
      )}

      <BottomSheet
        visible={sheetOpen}
        onClose={() => setSheetOpen(false)}
        title={picked === null ? undefined : sheetTitle(picked, t)}
      >
        {picked !== null && (
          <WeighInSheet
            key={`${picked.weight.id}-${picked.correcting}`}
            weight={picked.weight}
            correcting={picked.correcting}
            onCorrect={correct}
            onRemove={remove}
            onSave={save}
          />
        )}
      </BottomSheet>
    </View>
  );
};

export const WeighIns = memo(WeighInsView);
