import { MIN_BUDGET_KCAL, WATCH_CREDIT } from "@gloups/contracts";
import type { DaySummary } from "@gloups/contracts";
import { router } from "expo-router";
import type { TFunction } from "i18next";
import { useCallback, useEffect, useState } from "react";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import {
  ActivityIndicator,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Svg, { Line as SvgLine } from "react-native-svg";

import { Icon } from "@/components/icon";
import { SheetHeader } from "@/components/sheet-header";
import { Tap } from "@/components/tap";
import { lastSyncedAt, syncHealth } from "@/health/auto-sync";
import { healthStoreOffered } from "@/health/offered";
import { dateFormat, formatNumber } from "@/i18n/format";
import { formatKcal } from "@/lib/format";
import { useDayStore, todayKey } from "@/store/day";
import { useMeStore } from "@/store/me";
import type { Profile } from "@/store/me";
import type { Theme } from "@/theme/tokens";
import { useTheme } from "@/theme/use-theme";

/** When the health store was last read, as a sentence: "Lu il y a 5 min." */
const syncedLine = (t: TFunction, date: Date, now: Date): string => {
  const minutes = Math.round((now.getTime() - date.getTime()) / 60_000);

  if (minutes < 1) {
    return t("details.activity.syncedAgo", {
      when: t("details.activity.ago.justNow"),
    });
  }

  if (minutes < 60) {
    return t("details.activity.syncedAgo", {
      when: t("details.activity.ago.minutes", { minutes }),
    });
  }

  const hours = Math.round(minutes / 60);

  if (hours < 24) {
    return t("details.activity.syncedAgo", {
      when: t("details.activity.ago.hours", { hours }),
    });
  }

  return t("details.activity.syncedOn", {
    when: dateFormat({ day: "numeric", month: "long" }).format(date),
  });
};

/** One row of the addition, in a grouped list. */
const Line = ({
  label,
  detail,
  value,
  sign,
  first = false,
  children,
}: {
  label: string;
  detail?: string;
  value: string;
  sign?: string;
  first?: boolean;
  children?: ReactNode;
}) => {
  const theme = useTheme();

  return (
    <View
      style={{
        borderTopColor: theme.color.line,
        borderTopWidth: first ? 0 : StyleSheet.hairlineWidth,
        marginLeft: theme.space.lg,
        paddingRight: theme.space.lg,
        paddingVertical: 12,
      }}
    >
      <View style={{ alignItems: "baseline", flexDirection: "row", gap: 12 }}>
        <Text style={[theme.text.body, { color: theme.color.ink, flex: 1 }]}>
          {label}
        </Text>
        <Text
          style={[
            theme.text.body,
            {
              color:
                sign === undefined ? theme.color.ink : theme.color.inkSecondary,
            },
          ]}
        >
          {`${sign ?? ""}${value}\u00A0cal`}
        </Text>
      </View>
      {detail !== undefined && (
        <Text
          style={[
            theme.text.caption,
            { color: theme.color.inkSecondary, marginTop: 2 },
          ]}
        >
          {detail}
        </Text>
      )}
      {children}
    </View>
  );
};

const CHART_HEIGHT = 64;

const weekday = (date: string): string =>
  dateFormat({ timeZone: "UTC", weekday: "long" }).format(
    new Date(`${date}T12:00:00.000Z`)
  );

interface ChartDay {
  date: string;
  activeKcal: number;
  worn: boolean;
}

/**
 * The fortnight the usual day comes from, its average dashed across it, and
 * today after it in the accent colour: the bar the average is compared with.
 */
const Fortnight = ({
  days,
  today,
  usual,
}: {
  days: ChartDay[];
  today: ChartDay;
  usual: number;
}) => {
  const { t } = useTranslation();
  const theme = useTheme();
  // Null is today, whatever length the fortnight arrives with.
  const [chosen, setChosen] = useState<number | null>(null);
  const picked = chosen ?? days.length;
  const all = [...days, today];
  const top = Math.max(usual, ...all.map((day) => day.activeKcal), 1);
  const shown = all[picked] ?? today;

  return (
    <View style={{ gap: 6 }}>
      <Text style={[theme.text.meta, { color: theme.color.inkSecondary }]}>
        {t(
          picked !== days.length && !shown.worn
            ? "details.activity.fortnight.dayNotWorn"
            : "details.activity.fortnight.day",
          {
            day:
              picked === days.length
                ? t("details.activity.fortnight.today")
                : weekday(shown.date),
            kcal: formatKcal(shown.activeKcal),
          }
        )}
      </Text>
      <View
        style={{
          alignItems: "flex-end",
          flexDirection: "row",
          gap: 3,
          height: CHART_HEIGHT,
        }}
      >
        {all.map((day, index) => {
          const isToday = index === days.length;

          return (
            <Tap
              key={day.date}
              onPress={() => setChosen(isToday ? null : index)}
              accessibilityLabel={t("details.activity.fortnight.barLabel", {
                day: isToday
                  ? t("details.activity.fortnight.today")
                  : weekday(day.date),
                kcal: formatKcal(day.activeKcal),
              })}
              accessibilityState={{ selected: index === picked }}
              style={{
                flex: 1,
                height: CHART_HEIGHT,
                justifyContent: "flex-end",
              }}
            >
              <View
                style={{
                  backgroundColor: day.worn
                    ? theme.color.accent
                    : theme.color.track,
                  borderRadius: 3,
                  height: Math.max(3, (day.activeKcal / top) * CHART_HEIGHT),
                  opacity: index === picked || isToday || !day.worn ? 1 : 0.5,
                }}
              />
            </Tap>
          );
        })}
        {/* iOS draws no dashed border on a single side, so the dash is an SVG line. */}
        <Svg
          pointerEvents="none"
          width="100%"
          height={2}
          style={{
            bottom: (usual / top) * CHART_HEIGHT - 1,
            left: 0,
            position: "absolute",
          }}
        >
          <SvgLine
            x1="0"
            x2="100%"
            y1={1}
            y2={1}
            stroke={theme.color.inkSecondary}
            strokeWidth={1}
            strokeDasharray="2 3"
          />
        </Svg>
      </View>
      <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
        <Text
          style={[
            theme.text.caption,
            { color: theme.color.inkSecondary, fontSize: 12 },
          ]}
        >
          {t("details.activity.fortnight.start")}
        </Text>
        <Text
          style={[
            theme.text.caption,
            { color: theme.color.inkSecondary, fontSize: 12 },
          ]}
        >
          {t("details.activity.fortnight.end")}
        </Text>
      </View>
    </View>
  );
};

/** Today's movement against the usual day, and the stretch past it where eating more begins. */
const Road = ({ done, usual }: { done: number; usual: number }) => {
  const theme = useTheme();
  const span = Math.max(usual * 1.5, done, 1);
  const usualShare = usual / span;
  const doneShare = done / span;

  return (
    <View
      style={{
        backgroundColor: theme.color.track,
        borderRadius: 999,
        flexDirection: "row",
        height: 10,
        overflow: "hidden",
      }}
    >
      <View
        style={{
          backgroundColor: theme.color.positiveSoft,
          bottom: 0,
          left: `${usualShare * 100}%`,
          position: "absolute",
          right: 0,
          top: 0,
        }}
      />
      <View
        style={{
          backgroundColor: theme.color.positive,
          width: `${Math.min(doneShare, usualShare) * 100}%`,
        }}
      />
      {doneShare > usualShare && (
        <View
          style={{
            backgroundColor: theme.color.positiveText,
            width: `${(doneShare - usualShare) * 100}%`,
          }}
        />
      )}
      <View
        style={{
          backgroundColor: theme.color.card,
          bottom: 0,
          left: `${usualShare * 100}%`,
          marginLeft: -1,
          position: "absolute",
          top: 0,
          width: 2,
        }}
      />
    </View>
  );
};

/** The figures of the day, at zero until the summary is read. */
const figuresOf = (summary: DaySummary | null) => {
  const moving = summary?.movingKcal ?? 0;
  const usual = summary?.usualMovingKcal ?? 0;

  return {
    adjust: summary?.adjustKcal ?? 0,
    bonus:
      summary?.objectiveSource === "measured" ? Math.max(0, moving - usual) : 0,
    delta: summary?.deltaKcal ?? 0,
    done: summary?.activeDoneKcal ?? 0,
    fromWatch: summary?.usualSource === "watch",
    moving,
    objective: summary?.budgetKcal ?? 0,
    resting: summary?.restingKcal ?? 0,
    until: summary?.untilRaiseKcal ?? 0,
    usual,
  };
};

type Figures = ReturnType<typeof figuresOf>;

// What is left to move, said as a walk: a brisk one burns about 2.5 MET past rest,
// 2.5 x 3.5 x kg / 200 kcal a minute, rounded to five minutes.
const walkMinutesFor = (profile: Profile | null, until: number) =>
  profile === null || until <= 0
    ? null
    : Math.max(
        5,
        Math.round(until / ((2.5 * 3.5 * profile.weightKg) / 200) / 5) * 5
      );

const walkLabel = (t: TFunction, walkMinutes: number | null) => {
  if (walkMinutes === null) {
    return null;
  }

  if (walkMinutes < 60) {
    return t("details.activity.walk.minutes", { minutes: walkMinutes });
  }

  if (walkMinutes % 60 === 0) {
    return t("details.activity.walk.hours", {
      hours: Math.floor(walkMinutes / 60),
    });
  }

  return t("details.activity.walk.hoursMinutes", {
    hours: Math.floor(walkMinutes / 60),
    minutes: walkMinutes % 60,
    padded: String(walkMinutes % 60).padStart(2, "0"),
  });
};

const burnKey = (fromWatch: boolean, offered: boolean) => {
  if (fromWatch) {
    return "details.activity.burnWatch";
  }

  return offered
    ? "details.activity.burnProfile"
    : "details.activity.burnTypicalDay";
};

const cardStyle = (theme: Theme) =>
  ({
    backgroundColor: theme.color.card,
    borderRadius: theme.radius.card,
    marginTop: theme.space.md,
    overflow: "hidden",
  }) as const;

const linkRowStyle = (theme: Theme) =>
  ({
    alignItems: "center",
    borderTopColor: theme.color.line,
    borderTopWidth: StyleSheet.hairlineWidth,
    flexDirection: "row",
    gap: 10,
    marginLeft: theme.space.lg,
    minHeight: 48,
    paddingRight: theme.space.lg,
    paddingVertical: 11,
  }) as const;

const paragraphStyle = (theme: Theme) => [
  theme.text.label,
  { ...theme.font.body, color: theme.color.inkSecondary },
];

/** Where the day stands against the usual movement: raised, how far to go, or past it. */
const WatchHeadline = ({
  bonus,
  until,
  usual,
  walk,
}: {
  bonus: number;
  until: number;
  usual: number;
  walk: string | null;
}) => {
  const theme = useTheme();
  const { t } = useTranslation();

  if (bonus > 0) {
    return (
      <>
        {t("details.activity.raised.before")}
        <Text style={{ color: theme.color.positiveText }}>
          {t("details.activity.raised.highlight", {
            kcal: formatKcal(bonus),
          })}
        </Text>
        {t("details.activity.raised.after")}
      </>
    );
  }

  if (until > 0) {
    return (
      <>
        {t("details.activity.until.before")}
        <Text style={{ color: theme.color.positiveText }}>
          {walk === null
            ? t("details.activity.until.kcal", {
                kcal: formatKcal(until),
              })
            : t("details.activity.until.walk", { walk })}
        </Text>
        {t("details.activity.until.after")}
      </>
    );
  }

  return t("details.activity.beyond", { kcal: formatKcal(usual) });
};

/** The watch's part of the day, or why there is none when a store could give it. */
const WatchCard = ({
  fromWatch,
  offered,
  figures,
  walk,
}: {
  fromWatch: boolean;
  offered: boolean;
  figures: Figures;
  walk: string | null;
}) => {
  const theme = useTheme();
  const { t } = useTranslation();
  const card = cardStyle(theme);
  const paragraph = paragraphStyle(theme);
  const { bonus, done, until, usual } = figures;

  if (fromWatch) {
    return (
      <View style={[card, { gap: 10, padding: theme.space.lg }]}>
        <Text style={[theme.text.bodyStrong, { color: theme.color.ink }]}>
          <WatchHeadline
            bonus={bonus}
            until={until}
            usual={usual}
            walk={walk}
          />
        </Text>
        <Road done={done} usual={usual} />
        <Text
          style={[
            theme.text.caption,
            { color: theme.color.inkSecondary, marginTop: -4 },
          ]}
        >
          {t("details.activity.movedOfUsual", {
            done: formatKcal(done),
            usual: formatKcal(usual),
          })}
        </Text>
      </View>
    );
  }

  if (!offered) {
    return null;
  }

  return (
    <View style={[card, { padding: theme.space.lg }]}>
      <Text style={paragraph}>{t("details.activity.noWatch")}</Text>
    </View>
  );
};

/** The usual movement, and the two weeks it is the average of. */
const FortnightCard = ({
  summary,
  done,
  usual,
}: {
  summary: DaySummary;
  done: number;
  usual: number;
}) => {
  const theme = useTheme();
  const { t } = useTranslation();
  const card = cardStyle(theme);

  return (
    <View style={[card, { gap: 10, padding: theme.space.lg }]}>
      <View
        accessible
        accessibilityLabel={t("details.activity.averageLabel", {
          kcal: formatKcal(usual),
        })}
      >
        <Text style={[theme.text.caption, { color: theme.color.inkSecondary }]}>
          {t("details.activity.average")}
        </Text>
        <Text
          numberOfLines={1}
          adjustsFontSizeToFit
          minimumFontScale={0.6}
          style={[theme.text.body, { color: theme.color.inkSecondary }]}
        >
          <Text style={[theme.text.figure, { color: theme.color.ink }]}>
            {formatKcal(usual)}
          </Text>
          {t("details.activity.perDay")}
        </Text>
      </View>
      <Fortnight
        days={summary.recentActivity}
        today={{ activeKcal: done, date: "today", worn: true }}
        usual={usual}
      />
      {summary.recentActivity.some((day) => !day.worn) && (
        <Text
          style={[
            theme.text.caption,
            { color: theme.color.inkSecondary, fontSize: 12 },
          ]}
        >
          {t("details.activity.unwornDays")}
        </Text>
      )}
    </View>
  );
};

/** How the objective is calculated, once asked. */
const Explanation = ({
  fromWatch,
  offered,
  figures,
  profile,
}: {
  fromWatch: boolean;
  offered: boolean;
  figures: Figures;
  profile: Profile | null;
}) => {
  const theme = useTheme();
  const { t } = useTranslation();
  const store = t("details.activity.store");
  const paragraph = paragraphStyle(theme);
  const { delta, resting, usual } = figures;

  return (
    <View
      style={{
        gap: 8,
        marginLeft: theme.space.lg,
        paddingBottom: 14,
        paddingRight: theme.space.lg,
      }}
    >
      <Text style={paragraph}>
        {t(burnKey(fromWatch, offered), {
          resting: formatKcal(resting),
          store,
          usual: formatKcal(usual),
        })}
      </Text>
      {delta !== 0 && (
        <Text style={paragraph}>
          {t("details.activity.pace", {
            kcal: formatKcal(Math.abs(delta)),
          })}
        </Text>
      )}
      {profile !== null && (
        <Text style={paragraph}>
          {t("details.activity.floorExplained", {
            kcal: formatKcal(MIN_BUDGET_KCAL[profile.sex]),
          })}
        </Text>
      )}
      {fromWatch && (
        <Text style={paragraph}>
          {t("details.activity.watchCredit", {
            kcal: formatKcal(100 * WATCH_CREDIT),
          })}
        </Text>
      )}
    </View>
  );
};

/** Reads the health store now, and says when it was last read. */
const SyncRow = ({
  busy,
  synced,
  checkedAt,
  onSync,
}: {
  busy: boolean;
  synced: Date | null;
  checkedAt: Date;
  onSync: () => void;
}) => {
  const theme = useTheme();
  const { t } = useTranslation();
  const store = t("details.activity.store");
  const linkRow = linkRowStyle(theme);

  return (
    <Tap
      dim={false}
      disabled={busy}
      onPress={onSync}
      accessibilityState={{ busy }}
      style={linkRow}
    >
      <View style={{ flex: 1 }}>
        <Text style={[theme.text.body, { color: theme.color.accentText }]}>
          {t("details.activity.sync", { store })}
        </Text>
        <Text style={[theme.text.caption, { color: theme.color.inkSecondary }]}>
          {synced === null
            ? t("details.activity.neverSynced", { store })
            : syncedLine(t, synced, checkedAt)}
        </Text>
      </View>
      {busy && <ActivityIndicator color={theme.color.inkSecondary} />}
    </Tap>
  );
};

/**
 * The one page where the objective is explained, as the addition it is. The
 * day screen shows a figure and this says where it comes from: a number nobody
 * can trace is a number nobody acts on.
 */
const ActivityScreen = () => {
  const { t } = useTranslation();
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const summary = useDayStore((state) => state.summary);
  const profile = useMeStore((state) => state.profile);
  const [synced, setSynced] = useState<Date | null>(null);
  // When the sync time was last read, so "synced 5 min ago" counts from a fixed clock.
  const [checkedAt, setCheckedAt] = useState(() => new Date());
  const [busy, setBusy] = useState(false);
  const [explained, setExplained] = useState(false);

  const refresh = useCallback(async () => {
    setSynced(await lastSyncedAt());
    setCheckedAt(new Date());
  }, []);

  useEffect(() => {
    let live = true;

    const read = async () => {
      const at = await lastSyncedAt();

      if (!live) {
        return;
      }

      setSynced(at);
      setCheckedAt(new Date());
    };

    void read();

    return () => {
      live = false;
    };
  }, []);

  const now = async () => {
    setBusy(true);
    await syncHealth({ force: true });
    await useDayStore.getState().load(todayKey());
    await refresh();
    setBusy(false);
  };

  const figures = figuresOf(summary);

  const {
    adjust,
    bonus,
    delta,
    done,
    fromWatch,
    moving,
    objective,
    resting,
    usual,
  } = figures;

  // Without a store to connect, no line may promise what a watch would add.
  const offered = healthStoreOffered();

  const rate =
    profile?.rateKgPerWeek === undefined
      ? null
      : formatNumber(profile.rateKgPerWeek, { useGrouping: false });

  // A day so frugal the clinical floor had to lift it: without this line the
  // addition would not reach the figure on the card.
  const lifted = Math.max(0, objective - (resting + moving + delta + adjust));

  const card = cardStyle(theme);
  const linkRow = linkRowStyle(theme);

  return (
    <View style={{ backgroundColor: theme.color.background, flex: 1 }}>
      <SheetHeader onClose={() => router.back()} />

      <ScrollView
        contentContainerStyle={{
          paddingBottom: insets.bottom + 24,
          paddingHorizontal: theme.space.screen,
        }}
      >
        <Text
          accessibilityRole="header"
          style={[
            theme.text.title,
            { color: theme.color.ink, paddingHorizontal: theme.space.xs },
          ]}
        >
          {t("details.activity.title", { kcal: formatKcal(objective) })}
        </Text>

        <View style={card}>
          <Line
            first
            label={t("details.activity.bodyBurns")}
            value={formatKcal(resting + usual)}
          />
          {delta !== 0 && (
            <Line
              label={
                rate === null
                  ? t(
                      delta < 0
                        ? "details.activity.lose"
                        : "details.activity.gain"
                    )
                  : t(
                      delta < 0
                        ? "details.activity.loseRate"
                        : "details.activity.gainRate",
                      { rate }
                    )
              }
              value={formatKcal(Math.abs(delta))}
              sign={delta < 0 ? "− " : "+ "}
            />
          )}
          {adjust !== 0 && (
            <Line
              label={t("details.activity.adjustment")}
              detail={t("details.activity.adjustmentDetail")}
              value={formatKcal(Math.abs(adjust))}
              sign={adjust < 0 ? "− " : "+ "}
            >
              <Tap
                onPress={() => {
                  void useDayStore.getState().undoAdjustment();
                }}
                style={{
                  alignSelf: "flex-start",
                  justifyContent: "center",
                  minHeight: 44,
                }}
              >
                <Text
                  style={[theme.text.label, { color: theme.color.accentText }]}
                >
                  {t("details.activity.undoAdjustment")}
                </Text>
              </Tap>
            </Line>
          )}
          {lifted > 0 && (
            <Line
              label={t("details.activity.floor")}
              value={formatKcal(lifted)}
              sign="+ "
            />
          )}
          {bonus > 0 && (
            <Line
              label={t("details.activity.movedMore")}
              value={formatKcal(bonus)}
              sign="+ "
            />
          )}
          <View
            accessible
            accessibilityLabel={t("details.activity.totalLabel", {
              kcal: formatKcal(objective),
            })}
            style={[linkRow, { alignItems: "baseline" }]}
          >
            <Text
              style={[
                theme.text.bodyStrong,
                { color: theme.color.ink, flex: 1, fontWeight: "700" },
              ]}
            >
              {t("details.activity.total")}
            </Text>
            <Text
              numberOfLines={1}
              adjustsFontSizeToFit
              minimumFontScale={0.6}
              style={[
                theme.text.body,
                { color: theme.color.inkSecondary, flexShrink: 1 },
              ]}
            >
              <Text style={[theme.text.figure, { color: theme.color.ink }]}>
                {formatKcal(objective)}
              </Text>
              {"\u00A0cal"}
            </Text>
          </View>
        </View>

        <WatchCard
          fromWatch={fromWatch}
          offered={offered}
          figures={figures}
          walk={walkLabel(t, walkMinutesFor(profile, figures.until))}
        />

        {fromWatch && summary !== null && (
          <FortnightCard summary={summary} done={done} usual={usual} />
        )}

        <View style={card}>
          <Tap
            dim={false}
            onPress={() => setExplained((was) => !was)}
            accessibilityState={{ expanded: explained }}
            style={[linkRow, { borderTopWidth: 0 }]}
          >
            <Text
              style={[theme.text.body, { color: theme.color.ink, flex: 1 }]}
            >
              {t("details.activity.howCalculated")}
            </Text>
            <View
              style={{ transform: [{ rotate: explained ? "90deg" : "0deg" }] }}
            >
              <Icon
                name="chevron"
                color={theme.color.inkTertiary}
                size={14}
                weight="bold"
              />
            </View>
          </Tap>
          {explained && (
            <Explanation
              fromWatch={fromWatch}
              offered={offered}
              figures={figures}
              profile={profile}
            />
          )}
          <Tap
            dim={false}
            onPress={() => router.push("/settings/profile")}
            style={linkRow}
          >
            <Text
              style={[
                theme.text.body,
                { color: theme.color.accentText, flex: 1 },
              ]}
            >
              {t("details.activity.changeGoal")}
            </Text>
            <Icon
              name="chevron"
              color={theme.color.inkTertiary}
              size={14}
              weight="bold"
            />
          </Tap>
          {offered && (
            <SyncRow
              busy={busy}
              synced={synced}
              checkedAt={checkedAt}
              onSync={() => {
                void now();
              }}
            />
          )}
        </View>
      </ScrollView>
    </View>
  );
};

export default ActivityScreen;
