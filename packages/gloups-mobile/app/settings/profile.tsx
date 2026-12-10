import {
  MAX_SAFE_DEFICIT_RATIO,
  ageFromBirthYear,
  computeDailyBudget,
  dailyDeltaKcal,
  safeRateKgPerWeek,
  ADULT_AGE,
  lowestHealthyKg,
} from "@gloups/contracts";
import { router, usePreventRemove } from "expo-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  AccessibilityInfo,
  ActivityIndicator,
  Alert,
  ScrollView,
  Text,
  View,
} from "react-native";
import Animated from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Button } from "@/components/button";
import {
  Budget,
  GoalCard,
  PaceSection,
  ProfileDetails,
  SaveButton,
  Section,
  appear,
  footerStyle,
  rateOptions,
  settle,
  vanish,
  warningStyle,
} from "@/components/profile/sections";
import type { Panel } from "@/components/profile/sections";
import { Segmented } from "@/components/segmented";
import { Tap } from "@/components/tap";
import { useNow } from "@/lib/now";
import { formatArrival } from "@/lib/progress-format";
import { useSheetTop } from "@/lib/sheet";
import { useDayStore, todayKey } from "@/store/day";
import { toProfileDraft, useMeStore } from "@/store/me";
import type { Profile, ProfileDraft } from "@/store/me";
import { useProgressStore } from "@/store/progress";
import { useTheme } from "@/theme/use-theme";

type Draft = ProfileDraft;

const GOALS: { value: Draft["goal"]; rate: number }[] = [
  { rate: 0.5, value: "lose" },
  { rate: 0, value: "maintain" },
  { rate: 0.25, value: "gain" },
];

/** The movement the server measured, and the adjustment it last made. */
const savedMovement = (profile: Profile | null) => ({
  adjust: profile?.adjustKcal ?? 0,
  usual: profile?.usualMovingKcal ?? null,
});

/** What the server would refuse in the draft, and the target it would suggest. */
const limitsOf = (draft: Draft, now: Date) => {
  const losing = draft.goal === "lose";
  const floor = lowestHealthyKg(draft.heightCm);
  const minor = draft.birthYear > now.getFullYear() - ADULT_AGE;
  const expectingLoss = losing && draft.expecting;
  const underFloor = losing && draft.weightKg < floor;
  const aimsUnderFloor = losing && (draft.targetWeightKg ?? floor) < floor;
  // Without a weight to aim at, Progrès would have no road to draw.
  const noTarget = draft.goal !== "maintain" && draft.targetWeightKg === null;

  // The server refuses the first four, so Enregistrer says so before the round trip does.
  const unsafe =
    minor || expectingLoss || underFloor || aimsUnderFloor || noTarget;

  const suggested = losing
    ? Math.max(floor, Math.round(draft.weightKg - 5))
    : Math.round(draft.weightKg + 5);

  return {
    aimsUnderFloor,
    belowFloor: underFloor || aimsUnderFloor,
    expectingLoss,
    floor,
    losing,
    minor,
    noTarget,
    suggested,
    underFloor,
    unsafe,
  };
};

/** The figures on show: the ones the choices give, else the saved ones. */
const figuresOf = (
  draft: Draft,
  profile: Profile | null,
  live: { budget: number; maintenance: number; safeRate: number } | null,
  budget: number | null
) => {
  const maintenance = live?.maintenance ?? profile?.maintenanceKcal ?? 0;
  const safeRate = live?.safeRate ?? profile?.safeRateKgPerWeek ?? 0.25;
  const shown = live?.budget ?? budget;

  const tooFast =
    draft.goal === "lose" &&
    maintenance > 0 &&
    Math.abs(dailyDeltaKcal("lose", draft.rateKgPerWeek)) / maintenance >
      MAX_SAFE_DEFICIT_RATIO;

  return { maintenance, safeRate, shown, tooFast };
};

/**
 * The road as saved is the one Progrès draws from the scale: same dates in both places.
 * While the goal or the target is being changed, only the chosen pace can say where it leads.
 */
const trendArrivalOf = (
  draft: Draft,
  initial: Draft | null,
  projection: Parameters<typeof formatArrival>[0] | null
) => {
  const asSaved =
    initial !== null &&
    draft.goal === initial.goal &&
    draft.targetWeightKg === initial.targetWeightKg;

  return asSaved && projection !== null ? formatArrival(projection) : null;
};

const ProfileSettingsScreen = () => {
  const theme = useTheme();
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const sheetTop = useSheetTop();
  const { profile, load, saveProfile } = useMeStore();
  const loadDay = useDayStore((state) => state.load);
  const now = useNow();

  const projection = useProgressStore(
    (state) => state.progress?.projection ?? null
  );

  const [draft, setDraft] = useState<Draft | null>(null);
  const [initial, setInitial] = useState<Draft | null>(null);
  const [saving, setSaving] = useState(false);
  const [budget, setBudget] = useState<number | null>(null);
  const [failed, setFailed] = useState(false);
  const [open, setOpen] = useState<Panel | null>(null);
  const saved = useRef(false);
  const [discarded, setDiscarded] = useState(false);

  // Always read afresh: a weigh-in or a review since the last read moves the figures shown here.
  useEffect(() => {
    void load();
    // The arrival date shown here is the one Progrès projects.
    void useProgressStore.getState().load();
  }, [load]);

  // A fresher profile replaces the form as long as nothing was changed in it.
  // Only a new profile resets the form; the draft changing is the person typing.
  const [seenProfile, setSeenProfile] = useState<typeof profile>(null);

  if (profile !== seenProfile) {
    setSeenProfile(profile);

    if (
      profile !== null &&
      (draft === null || JSON.stringify(draft) === JSON.stringify(initial))
    ) {
      const rest = toProfileDraft(profile);
      setDraft(rest);
      setInitial(rest);
      setBudget(profile.baseBudgetKcal);
    }
  }

  const dirty = useMemo(
    () =>
      draft !== null &&
      initial !== null &&
      JSON.stringify(draft) !== JSON.stringify(initial),
    [draft, initial]
  );

  // A swipe or the close button would otherwise drop every change without a word.
  usePreventRemove(dirty && !discarded, ({ repeat }) => {
    if (saved.current) {
      setDiscarded(true);
      repeat();

      return;
    }

    Alert.alert(
      t("account.profile.discard.title"),
      t("account.profile.discard.body"),
      [
        { style: "cancel", text: t("common.continue") },
        {
          onPress: () => {
            setDiscarded(true);
            repeat();
          },
          style: "destructive",
          text: t("account.profile.discard.confirm"),
        },
      ]
    );
  });

  const save = async () => {
    if (draft === null) {
      return;
    }

    setSaving(true);
    setFailed(false);
    const result = await saveProfile(draft);
    setSaving(false);

    if (result === null) {
      setFailed(true);
      AccessibilityInfo.announceForAccessibility(t("account.profile.failed"));

      return;
    }

    setBudget(result);
    void loadDay(todayKey());
    void useProgressStore.getState().load();
    saved.current = true;
    router.back();
  };

  /**
   * The same arithmetic the server runs, run here as the choices are made:
   * the budget pinned on top answers every change.
   */
  const { adjust, usual } = savedMovement(profile);

  const live = useMemo(() => {
    if (draft === null) {
      return null;
    }

    const ageYears = ageFromBirthYear(draft.birthYear);

    const body = {
      ageYears,
      heightCm: draft.heightCm,
      sex: draft.sex,
      weightKg: draft.weightKg,
    };

    // Half-typed figures would put a nonsense objective on screen.
    if (
      body.weightKg <= 0 ||
      body.heightCm <= 0 ||
      ageYears <= 0 ||
      ageYears > 120
    ) {
      return null;
    }

    const computed = computeDailyBudget({
      activityLevel: draft.activityLevel,
      adjustKcal: adjust,
      body,
      goal: draft.goal,
      rateKgPerWeek: draft.rateKgPerWeek,
      targetWeightKg: draft.targetWeightKg,
      usualMovingKcal: usual,
    });

    return {
      budget: computed.baseKcal,
      maintenance: computed.maintenanceKcal,
      safeRate: safeRateKgPerWeek(computed.maintenanceKcal),
    };
  }, [draft, usual, adjust]);

  if (draft === null) {
    return (
      <View
        style={{
          alignItems: "center",
          backgroundColor: theme.color.background,
          flex: 1,
          justifyContent: "center",
        }}
      >
        <ActivityIndicator color={theme.color.accent} />
      </View>
    );
  }

  const { maintenance, safeRate, shown, tooFast } = figuresOf(
    draft,
    profile,
    live,
    budget
  );

  const {
    aimsUnderFloor,
    belowFloor,
    expectingLoss,
    floor,
    losing,
    minor,
    noTarget,
    suggested,
    underFloor,
    unsafe,
  } = limitsOf(draft, now);

  const pickGoal = (next: Draft["goal"]) => {
    const picked = GOALS.find((option) => option.value === next);
    setDraft({
      ...draft,
      goal: next,
      rateKgPerWeek:
        next === "lose"
          ? Math.min(picked?.rate ?? draft.rateKgPerWeek, safeRate)
          : (picked?.rate ?? draft.rateKgPerWeek),
      targetWeightKg:
        next === "maintain"
          ? null
          : (draft.targetWeightKg ??
            (next === "lose"
              ? Math.max(floor, Math.round(draft.weightKg - 5))
              : Math.round(draft.weightKg + 5))),
    });
  };

  const rates = rateOptions(t, draft, maintenance, now);

  const arrival =
    rates.find((rate) => rate.value === String(draft.rateKgPerWeek))?.date ??
    null;

  const trendArrival = trendArrivalOf(draft, initial, projection);

  // A refused profile offers its own way out rather than a grey button alone.
  const fixOf = () => {
    if (minor) {
      return null;
    }

    if (expectingLoss || underFloor) {
      return {
        handlePress: () => pickGoal("maintain"),
        label: t("account.profile.fix.maintain"),
      };
    }

    if (aimsUnderFloor) {
      return {
        handlePress: () => setDraft({ ...draft, targetWeightKg: floor }),
        label: t("account.profile.fix.aim", { kg: floor }),
      };
    }

    return noTarget
      ? {
          handlePress: () => setDraft({ ...draft, targetWeightKg: suggested }),
          label: t("account.profile.fix.aim", { kg: suggested }),
        }
      : null;
  };

  const fix = fixOf();
  const footer = footerStyle(theme);
  const warning = warningStyle(theme);

  const toggle = (section: Panel) => setOpen(open === section ? null : section);

  return (
    <View style={{ backgroundColor: theme.color.background, flex: 1 }}>
      <View
        style={{
          alignItems: "center",
          flexDirection: "row",
          minHeight: sheetTop + 44,
          paddingHorizontal: theme.space.sm,
          paddingTop: sheetTop,
        }}
      >
        <Tap
          onPress={() => router.back()}
          accessibilityLabel={t("common.cancel")}
          style={{
            justifyContent: "center",
            minHeight: 44,
            minWidth: 100,
            paddingHorizontal: theme.space.sm,
          }}
        >
          <Text style={[theme.text.body, { color: theme.color.accentText }]}>
            {t("common.cancel")}
          </Text>
        </Tap>
        <Text
          accessibilityRole="header"
          numberOfLines={1}
          style={[
            theme.text.bodyStrong,
            { color: theme.color.ink, flex: 1, textAlign: "center" },
          ]}
        >
          {t("account.profile.title")}
        </Text>
        <SaveButton
          saving={saving}
          unsafe={unsafe}
          onSave={() => {
            void save();
          }}
        />
      </View>

      <ScrollView
        keyboardShouldPersistTaps="handled"
        automaticallyAdjustKeyboardInsets
        contentContainerStyle={{
          gap: theme.space.xl,
          paddingBottom: insets.bottom + 24,
          paddingHorizontal: theme.space.screen,
          paddingTop: theme.space.xs,
        }}
      >
        {shown !== null && (
          <Budget
            value={shown}
            maintenance={maintenance}
            adjust={adjust}
            goal={draft.goal}
            dim={unsafe}
          />
        )}

        <Section label={t("account.profile.goal")}>
          <Segmented
            options={GOALS.map((option) => ({
              label: t(`account.profile.goals.${option.value}`),
              value: option.value,
            }))}
            value={draft.goal}
            onChange={(value) => {
              const goal = GOALS.find((option) => option.value === value);

              if (goal !== undefined) {
                pickGoal(goal.value);
              }
            }}
          />
          {expectingLoss && (
            <Animated.View entering={appear} exiting={vanish} layout={settle}>
              <Text style={warning}>{t("account.profile.expecting")}</Text>
            </Animated.View>
          )}

          <GoalCard
            draft={draft}
            setDraft={setDraft}
            suggested={suggested}
            aimsUnderFloor={aimsUnderFloor}
            trendArrival={trendArrival}
            arrival={arrival}
          />
          {losing && (
            // Always there, as a fact or as a warning, so crossing the floor while typing moves nothing.
            <Animated.Text
              layout={settle}
              style={[
                footer,
                { minHeight: 36 },
                belowFloor && {
                  color: theme.color.accentText,
                },
              ]}
            >
              {belowFloor
                ? t("account.profile.floorWarning", { floor })
                : t("account.profile.floorFact", { floor })}
            </Animated.Text>
          )}
          {fix !== null && (
            <Animated.View entering={appear} exiting={vanish} layout={settle}>
              <Button
                label={fix.label}
                variant="secondary"
                onPress={fix.handlePress}
              />
            </Animated.View>
          )}
        </Section>

        {draft.goal !== "maintain" && (
          <PaceSection
            draft={draft}
            setDraft={setDraft}
            rates={rates}
            arrival={arrival}
            tooFast={tooFast}
            safeRate={safeRate}
          />
        )}

        <ProfileDetails
          draft={draft}
          setDraft={setDraft}
          open={open}
          onToggle={toggle}
          usual={usual}
          minor={minor}
        />

        {failed && (
          <Animated.View entering={appear} exiting={vanish} layout={settle}>
            <Text
              style={[
                theme.text.caption,
                {
                  color: theme.color.danger,
                  paddingHorizontal: theme.space.lg,
                },
              ]}
            >
              {t("account.profile.failed")}
            </Text>
          </Animated.View>
        )}
      </ScrollView>
    </View>
  );
};

export default ProfileSettingsScreen;
