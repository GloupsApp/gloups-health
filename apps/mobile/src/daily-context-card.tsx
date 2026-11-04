import type { DailyContext } from "@gloups/contracts";
import { AccountApiError } from "@gloups/contracts/client";
import { GloupsCard, gloupsThemes } from "@gloups/ui";
import { useFocusEffect } from "expo-router";
import { useCallback, useState } from "react";
import {
  AppState,
  Pressable,
  StyleSheet,
  Text,
  useColorScheme,
  View,
} from "react-native";

import { SessionRetiredError } from "./auth-client";
import { openCompanionSession } from "./companion-client";
import type { DaySelection } from "./day-selection";

const styles = StyleSheet.create({
  action: { alignSelf: "flex-start", justifyContent: "center", minHeight: 44 },
  card: { gap: 12, padding: 16 },
  group: { gap: 6 },
  heading: { fontSize: 17, fontWeight: "600" },
  label: { fontSize: 15, fontWeight: "600" },
  source: {
    borderTopWidth: StyleSheet.hairlineWidth,
    gap: 4,
    paddingVertical: 8,
  },
});

type ContextResult =
  | { request: string; kind: "failed" }
  | { request: string; kind: "ready"; value: DailyContext };

type ReadableContext = Extract<DailyContext, { state: "ready" }>;

type Health = Extract<ReadableContext["health"], { state: "available" }>;

interface SourceRecord {
  readonly sample: {
    readonly id: string;
    readonly startsAt: string;
    readonly endsAt: string;
    readonly recordedAt: string | null;
    readonly timeZone: string | null;
    readonly source: { readonly name: string };
  };
  readonly importedAt: string | null;
}

const formatTime = (instant: string, timeZone: string) =>
  new Date(instant).toLocaleString(undefined, { timeZone });

const timeOrUnknown = (instant: string | null, timeZone: string) =>
  instant === null ? "unknown" : formatTime(instant, timeZone);

const measurement = (value: number | null, unit: string) =>
  value === null ? "No data" : `${Math.round(value).toLocaleString()} ${unit}`;

const formatFreshness = (state: Health["sleep"]["freshness"]["state"]) => {
  switch (state) {
    case "fresh": {
      return "Imported within a day";
    }

    case "stale": {
      return "Import is over a day old";
    }

    case "unknown": {
      return "Import time unknown";
    }

    default: {
      const exhaustive: never = state;

      return exhaustive;
    }
  }
};

const formatCoverage = (state: Health["sleep"]["coverage"]) => {
  switch (state) {
    case "complete": {
      return "Recorded";
    }

    case "partial": {
      return "Partial records";
    }

    case "missing": {
      return "No readable records";
    }

    default: {
      const exhaustive: never = state;

      return exhaustive;
    }
  }
};

const ImportedSources = ({
  label,
  records,
}: {
  label: string;
  records: readonly SourceRecord[];
}) => {
  const [count, setCount] = useState(0);
  const theme = gloupsThemes[useColorScheme() ?? "light"];

  if (records.length === 0) {
    return null;
  }

  return (
    <View style={styles.group}>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: count > 0 }}
        onPress={() => setCount(count === 0 ? 10 : 0)}
        style={styles.action}
      >
        <Text style={{ color: theme.protein }}>
          {count === 0 ? `Show ${label} sources` : `Hide ${label} sources`}
        </Text>
      </Pressable>
      {records.slice(0, count).map(({ importedAt, sample }) => {
        const timeZone = sample.timeZone ?? "UTC";

        return (
          <View
            key={sample.id}
            style={[styles.source, { borderTopColor: theme.border }]}
          >
            <Text style={[styles.label, { color: theme.ink }]}>
              {sample.source.name}
            </Text>
            <Text style={{ color: theme.muted }}>
              {formatTime(sample.startsAt, timeZone)} to{" "}
              {formatTime(sample.endsAt, timeZone)} ·{" "}
              {sample.timeZone ?? "UTC (source timezone unknown)"}
            </Text>
            <Text style={{ color: theme.muted }}>
              Recorded {timeOrUnknown(sample.recordedAt, timeZone)} · Imported{" "}
              {timeOrUnknown(importedAt, timeZone)}
            </Text>
          </View>
        );
      })}
      {count > 0 && count < records.length && (
        <Pressable
          accessibilityRole="button"
          onPress={() => setCount(count + 10)}
          style={styles.action}
        >
          <Text style={{ color: theme.protein }}>
            Show more {label} sources
          </Text>
        </Pressable>
      )}
    </View>
  );
};

const MovementFact = ({
  label,
  unit,
  reading,
}: {
  label: string;
  unit: string;
  reading: Health["movement"]["steps"];
}) => {
  const theme = gloupsThemes[useColorScheme() ?? "light"];

  const contributors = reading.evidence.filter(
    ({ creditedMilliseconds }) => creditedMilliseconds > 0
  );

  const conflicting = reading.evidence.some(({ conflict }) => conflict);

  return (
    <View style={styles.group}>
      <Text style={{ color: theme.ink }}>
        {label} · {measurement(reading.value, unit)}
      </Text>
      <Text style={{ color: theme.muted }}>
        {formatCoverage(reading.coverage)} ·{" "}
        {formatFreshness(reading.freshness.state)}
        {conflicting ? " · Sources overlap" : ""}
      </Text>
      <ImportedSources label={label.toLowerCase()} records={contributors} />
    </View>
  );
};

const HealthFacts = ({ health }: { health: Health }) => {
  const theme = gloupsThemes[useColorScheme() ?? "light"];
  const { sleep, movement, workouts } = health;
  const asleep = sleep.night?.asleepSeconds ?? null;
  const inBed = sleep.night?.inBedSeconds ?? null;

  return (
    <>
      <View style={styles.group}>
        <Text style={[styles.label, { color: theme.ink }]}>Sleep</Text>
        <Text style={{ color: theme.ink }}>
          Asleep · {measurement(asleep === null ? null : asleep / 60, "min")}
          {" · "}In bed ·{" "}
          {measurement(inBed === null ? null : inBed / 60, "min")}
        </Text>
        <Text style={{ color: theme.muted }}>
          {formatCoverage(sleep.coverage)} ·{" "}
          {formatFreshness(sleep.freshness.state)}
          {sleep.conflicting ? " · Multiple sources" : ""}
        </Text>
        <ImportedSources
          label="sleep"
          records={sleep.evidence.filter(({ contributed }) => contributed)}
        />
      </View>
      <View style={styles.group}>
        <Text style={[styles.label, { color: theme.ink }]}>Movement</Text>
        <MovementFact label="Steps" reading={movement.steps} unit="steps" />
        <MovementFact
          label="Active energy"
          reading={movement.activeEnergy}
          unit="kcal"
        />
        <MovementFact label="Exercise" reading={movement.exercise} unit="min" />
      </View>
      <View style={styles.group}>
        <Text style={[styles.label, { color: theme.ink }]}>Workouts</Text>
        <Text style={{ color: theme.ink }}>
          {workouts.records.length === 0
            ? "No readable workout records"
            : `${workouts.records.length} recorded`}
        </Text>
        <Text style={{ color: theme.muted }}>
          {formatCoverage(workouts.coverage)} ·{" "}
          {formatFreshness(workouts.freshness.state)}
        </Text>
        <ImportedSources label="workout" records={workouts.records} />
      </View>
    </>
  );
};

const DailyFacts = ({ context }: { context: ReadableContext }) => {
  const theme = gloupsThemes[useColorScheme() ?? "light"];
  const { checkIn, health, mealDay } = context;
  const [showCheckIn, setShowCheckIn] = useState(false);
  const [showMeals, setShowMeals] = useState(false);

  return (
    <>
      <Text style={{ color: theme.ink }}>
        {checkIn.state === "recorded"
          ? `Check-in · Energy ${checkIn.checkIn.energy}/5 · Mood ${checkIn.checkIn.mood}/5`
          : "Check-in · No record"}
      </Text>
      {checkIn.state === "recorded" && (
        <>
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ expanded: showCheckIn }}
            onPress={() => setShowCheckIn(!showCheckIn)}
            style={styles.action}
          >
            <Text style={{ color: theme.protein }}>
              {showCheckIn ? "Hide check-in source" : "Show check-in source"}
            </Text>
          </Pressable>
          {showCheckIn && (
            <Text style={{ color: theme.muted }}>
              Manual · Observed{" "}
              {formatTime(checkIn.checkIn.observedAt, checkIn.checkIn.timeZone)}{" "}
              · Recorded{" "}
              {formatTime(checkIn.checkIn.recordedAt, checkIn.checkIn.timeZone)}{" "}
              · Updated{" "}
              {formatTime(checkIn.checkIn.updatedAt, checkIn.checkIn.timeZone)}{" "}
              · {checkIn.checkIn.timeZone}
            </Text>
          )}
        </>
      )}
      <Text style={{ color: theme.ink }}>
        {mealDay.meals.length === 0
          ? "Meals · No records"
          : `Meals · ${mealDay.meals.length} recorded`}
      </Text>
      {mealDay.meals.length > 0 && (
        <>
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ expanded: showMeals }}
            onPress={() => setShowMeals(!showMeals)}
            style={styles.action}
          >
            <Text style={{ color: theme.protein }}>
              {showMeals ? "Hide meal sources" : "Show meal sources"}
            </Text>
          </Pressable>
          {showMeals &&
            mealDay.meals.map((meal) => (
              <View
                key={meal.id}
                style={[styles.source, { borderTopColor: theme.border }]}
              >
                <Text style={{ color: theme.ink }}>{meal.name}</Text>
                <Text style={{ color: theme.muted }}>
                  Manual · Eaten {formatTime(meal.consumedAt, meal.timeZone)} ·{" "}
                  Recorded {formatTime(meal.recordedAt, meal.timeZone)} ·{" "}
                  Updated {formatTime(meal.updatedAt, meal.timeZone)} ·{" "}
                  {meal.timeZone}
                </Text>
              </View>
            ))}
        </>
      )}
      {health.state === "available" ? (
        <HealthFacts health={health} />
      ) : (
        <Text style={{ color: theme.muted }}>
          Apple Health imports are unavailable in this environment.
        </Text>
      )}
    </>
  );
};

const readContext = async (
  accountId: string,
  selection: DaySelection,
  signal: AbortSignal
) => {
  const { assertCurrent, client } = await openCompanionSession(
    accountId,
    signal
  );

  const result = await client.daily(selection, signal);
  await assertCurrent();

  if (
    result.date !== selection.date ||
    result.timeZone !== selection.timeZone
  ) {
    throw new Error("Unexpected daily context selection");
  }

  return result;
};

export const DailyContextCard = ({
  accountId,
  selection,
  refresh,
  onAuthenticationRequired,
}: {
  accountId: string;
  selection: DaySelection;
  refresh: string;
  onAuthenticationRequired: () => void;
}) => {
  const [result, setResult] = useState<ContextResult>();
  const [attempt, setAttempt] = useState(0);
  const theme = gloupsThemes[useColorScheme() ?? "light"];
  const request = `${refresh}:${attempt}`;

  const state =
    result?.request === request ? result : { kind: "loading" as const };

  const load = useCallback(
    async (signal: AbortSignal) => {
      setResult(undefined);

      try {
        const value = await readContext(accountId, selection, signal);

        if (!signal.aborted) {
          setResult({ kind: "ready", request, value });
        }
      } catch (error) {
        if (signal.aborted) {
          return;
        }

        setResult({ kind: "failed", request });

        if (
          error instanceof SessionRetiredError ||
          (error instanceof AccountApiError && error.status === 401)
        ) {
          onAuthenticationRequired();
        }
      }
    },
    [accountId, onAuthenticationRequired, request, selection]
  );

  useFocusEffect(
    useCallback(() => {
      let controller = new AbortController();

      const update = (active: boolean) => {
        controller.abort();

        if (active) {
          controller = new AbortController();
          void load(controller.signal);
        }
      };

      update(AppState.currentState === "active");

      const subscription = AppState.addEventListener("change", (next) =>
        update(next === "active")
      );

      return () => {
        subscription.remove();
        controller.abort();
      };
    }, [load])
  );

  return (
    <GloupsCard style={styles.card}>
      <Text
        accessibilityRole="header"
        style={[styles.heading, { color: theme.ink }]}
      >
        Day at a glance
      </Text>
      {state.kind === "ready" && state.value.state === "ready" && (
        <DailyFacts context={state.value} />
      )}
      {state.kind === "ready" && state.value.state === "storage_required" && (
        <Text style={{ color: theme.muted }}>
          Allow health record storage in Settings to see the daily summary.
        </Text>
      )}
      {state.kind === "loading" && (
        <Text style={{ color: theme.muted }}>Loading your day…</Text>
      )}
      {state.kind === "failed" && (
        <Pressable
          accessibilityRole="button"
          onPress={() => setAttempt(attempt + 1)}
          style={styles.action}
        >
          <Text style={{ color: theme.protein }}>Reload daily summary</Text>
        </Pressable>
      )}
    </GloupsCard>
  );
};
