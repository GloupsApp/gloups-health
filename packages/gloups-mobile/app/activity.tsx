import { MIN_BUDGET_KCAL, WATCH_CREDIT } from "@gloups/contracts";
import { router } from "expo-router";
import type { TFunction } from "i18next";
import { useCallback, useEffect, useState, type ReactNode } from "react";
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

import { Icon } from "@/components/Icon";
import { SheetHeader } from "@/components/SheetHeader";
import { Tap } from "@/components/Tap";
import { lastSyncedAt, syncHealth } from "@/health/auto-sync";
import { healthStoreOffered } from "@/health/offered";
import { dateFormat, formatNumber } from "@/i18n/format";
import { formatKcal } from "@/lib/format";
import { useDayStore, todayKey } from "@/store/day";
import { useMeStore } from "@/store/me";
import { useTheme } from "@/theme/useTheme";

/** When the health store was last read, as a sentence: "Lu il y a 5 min." */
function syncedLine(t: TFunction, date: Date, now: Date): string {
  const minutes = Math.round((now.getTime() - date.getTime()) / 60000);
  if (minutes < 1)
    return t("details.activity.syncedAgo", {
      when: t("details.activity.ago.justNow"),
    });
  if (minutes < 60)
    return t("details.activity.syncedAgo", {
      when: t("details.activity.ago.minutes", { minutes }),
    });

  const hours = Math.round(minutes / 60);
  if (hours < 24)
    return t("details.activity.syncedAgo", {
      when: t("details.activity.ago.hours", { hours }),
    });
  return t("details.activity.syncedOn", {
    when: dateFormat({ day: "numeric", month: "long" }).format(date),
  });
}

/** One row of the addition, in a grouped list. */
function Line({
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
}) {
  const theme = useTheme();

  return (
    <View
      style={{
        marginLeft: theme.space.lg,
        paddingRight: theme.space.lg,
        paddingVertical: 12,
        borderTopWidth: first ? 0 : StyleSheet.hairlineWidth,
        borderTopColor: theme.color.line,
      }}
    >
      <View style={{ flexDirection: "row", alignItems: "baseline", gap: 12 }}>
        <Text style={[theme.text.body, { flex: 1, color: theme.color.ink }]}>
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
          {`${sign ?? ""}${value}\u00a0cal`}
        </Text>
      </View>
      {detail !== undefined && (
        <Text
          style={[
            theme.text.caption,
            { marginTop: 2, color: theme.color.inkSecondary },
          ]}
        >
          {detail}
        </Text>
      )}
      {children}
    </View>
  );
}

const CHART_HEIGHT = 64;
function weekday(date: string): string {
  return dateFormat({ weekday: "long", timeZone: "UTC" }).format(
    new Date(`${date}T12:00:00.000Z`)
  );
}

interface ChartDay {
  date: string;
  activeKcal: number;
  worn: boolean;
}

/**
 * The fortnight the usual day comes from, its average dashed across it, and
 * today after it in the accent colour: the bar the average is compared with.
 */
function Fortnight({
  days,
  today,
  usual,
}: {
  days: ChartDay[];
  today: ChartDay;
  usual: number;
}) {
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
          height: CHART_HEIGHT,
          flexDirection: "row",
          alignItems: "flex-end",
          gap: 3,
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
                  height: Math.max(3, (day.activeKcal / top) * CHART_HEIGHT),
                  borderRadius: 3,
                  backgroundColor: day.worn
                    ? theme.color.accent
                    : theme.color.track,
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
            position: "absolute",
            left: 0,
            bottom: (usual / top) * CHART_HEIGHT - 1,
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
            { fontSize: 12, color: theme.color.inkSecondary },
          ]}
        >
          {t("details.activity.fortnight.start")}
        </Text>
        <Text
          style={[
            theme.text.caption,
            { fontSize: 12, color: theme.color.inkSecondary },
          ]}
        >
          {t("details.activity.fortnight.end")}
        </Text>
      </View>
    </View>
  );
}

/** Today's movement against the usual day, and the stretch past it where eating more begins. */
function Road({ done, usual }: { done: number; usual: number }) {
  const theme = useTheme();
  const span = Math.max(usual * 1.5, done, 1);
  const usualShare = usual / span;
  const doneShare = done / span;

  return (
    <View
      style={{
        height: 10,
        borderRadius: 999,
        overflow: "hidden",
        flexDirection: "row",
        backgroundColor: theme.color.track,
      }}
    >
      <View
        style={{
          position: "absolute",
          left: `${usualShare * 100}%`,
          right: 0,
          top: 0,
          bottom: 0,
          backgroundColor: theme.color.positiveSoft,
        }}
      />
      <View
        style={{
          width: `${Math.min(doneShare, usualShare) * 100}%`,
          backgroundColor: theme.color.positive,
        }}
      />
      {doneShare > usualShare && (
        <View
          style={{
            width: `${(doneShare - usualShare) * 100}%`,
            backgroundColor: theme.color.positiveText,
          }}
        />
      )}
      <View
        style={{
          position: "absolute",
          left: `${usualShare * 100}%`,
          top: 0,
          bottom: 0,
          width: 2,
          marginLeft: -1,
          backgroundColor: theme.color.card,
        }}
      />
    </View>
  );
}

/**
 * The one page where the objective is explained, as the addition it is. The
 * day screen shows a figure and this says where it comes from: a number nobody
 * can trace is a number nobody acts on.
 */
export default function ActivityScreen() {
  const { t } = useTranslation();
  const theme = useTheme();
  const store = t("details.activity.store");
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
    void lastSyncedAt().then((at) => {
      if (!live) return;
      setSynced(at);
      setCheckedAt(new Date());
    });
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

  const objective = summary?.budgetKcal ?? 0;
  const resting = summary?.restingKcal ?? 0;
  const moving = summary?.movingKcal ?? 0;
  const usual = summary?.usualMovingKcal ?? 0;
  const delta = summary?.deltaKcal ?? 0;
  const adjust = summary?.adjustKcal ?? 0;
  const done = summary?.activeDoneKcal ?? 0;
  const until = summary?.untilRaiseKcal ?? 0;
  const fromWatch = summary?.usualSource === "watch";
  // Without a store to connect, no line may promise what a watch would add.
  const offered = healthStoreOffered();
  const bonus =
    summary?.objectiveSource === "measured" ? Math.max(0, moving - usual) : 0;
  const rate =
    profile?.rateKgPerWeek === undefined
      ? null
      : formatNumber(profile.rateKgPerWeek, { useGrouping: false });
  // A day so frugal the clinical floor had to lift it: without this line the
  // addition would not reach the figure on the card.
  const lifted = Math.max(0, objective - (resting + moving + delta + adjust));
  // What is left to move, said as a walk: a brisk one burns about 2.5 MET past rest,
  // 2.5 x 3.5 x kg / 200 kcal a minute, rounded to five minutes.
  const walkMinutes =
    profile === null || until <= 0
      ? null
      : Math.max(
          5,
          Math.round(until / ((2.5 * 3.5 * profile.weightKg) / 200) / 5) * 5
        );
  const walk =
    walkMinutes === null
      ? null
      : walkMinutes < 60
        ? t("details.activity.walk.minutes", { minutes: walkMinutes })
        : walkMinutes % 60 === 0
          ? t("details.activity.walk.hours", {
              hours: Math.floor(walkMinutes / 60),
            })
          : t("details.activity.walk.hoursMinutes", {
              hours: Math.floor(walkMinutes / 60),
              minutes: walkMinutes % 60,
              padded: String(walkMinutes % 60).padStart(2, "0"),
            });
  const card = {
    marginTop: theme.space.md,
    backgroundColor: theme.color.card,
    borderRadius: theme.radius.card,
    overflow: "hidden",
  } as const;
  const linkRow = {
    minHeight: 48,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    marginLeft: theme.space.lg,
    paddingRight: theme.space.lg,
    paddingVertical: 11,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: theme.color.line,
  } as const;
  const paragraph = [
    theme.text.label,
    { ...theme.font.body, color: theme.color.inkSecondary },
  ];

  return (
    <View style={{ flex: 1, backgroundColor: theme.color.background }}>
      <SheetHeader onClose={() => router.back()} />

      <ScrollView
        contentContainerStyle={{
          paddingHorizontal: theme.space.screen,
          paddingBottom: insets.bottom + 24,
        }}
      >
        <Text
          accessibilityRole="header"
          style={[
            theme.text.title,
            { paddingHorizontal: theme.space.xs, color: theme.color.ink },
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
                onPress={() => void useDayStore.getState().undoAdjustment()}
                style={{
                  minHeight: 44,
                  justifyContent: "center",
                  alignSelf: "flex-start",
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
                { flex: 1, fontWeight: "700", color: theme.color.ink },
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
                { flexShrink: 1, color: theme.color.inkSecondary },
              ]}
            >
              <Text style={[theme.text.figure, { color: theme.color.ink }]}>
                {formatKcal(objective)}
              </Text>
              {"\u00a0cal"}
            </Text>
          </View>
        </View>

        {fromWatch ? (
          <View style={[card, { padding: theme.space.lg, gap: 10 }]}>
            <Text style={[theme.text.bodyStrong, { color: theme.color.ink }]}>
              {bonus > 0 ? (
                <>
                  {t("details.activity.raised.before")}
                  <Text style={{ color: theme.color.positiveText }}>
                    {t("details.activity.raised.highlight", {
                      kcal: formatKcal(bonus),
                    })}
                  </Text>
                  {t("details.activity.raised.after")}
                </>
              ) : until > 0 ? (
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
              ) : (
                t("details.activity.beyond", { kcal: formatKcal(usual) })
              )}
            </Text>
            <Road done={done} usual={usual} />
            <Text
              style={[
                theme.text.caption,
                { marginTop: -4, color: theme.color.inkSecondary },
              ]}
            >
              {t("details.activity.movedOfUsual", {
                done: formatKcal(done),
                usual: formatKcal(usual),
              })}
            </Text>
          </View>
        ) : (
          offered && (
            <View style={[card, { padding: theme.space.lg }]}>
              <Text style={paragraph}>{t("details.activity.noWatch")}</Text>
            </View>
          )
        )}

        {fromWatch && summary !== null && (
          <View style={[card, { padding: theme.space.lg, gap: 10 }]}>
            <View
              accessible
              accessibilityLabel={t("details.activity.averageLabel", {
                kcal: formatKcal(usual),
              })}
            >
              <Text
                style={[
                  theme.text.caption,
                  { color: theme.color.inkSecondary },
                ]}
              >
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
              today={{ date: "today", activeKcal: done, worn: true }}
              usual={usual}
            />
            {summary.recentActivity.some((day) => !day.worn) && (
              <Text
                style={[
                  theme.text.caption,
                  { fontSize: 12, color: theme.color.inkSecondary },
                ]}
              >
                {t("details.activity.unwornDays")}
              </Text>
            )}
          </View>
        )}

        <View style={card}>
          <Tap
            dim={false}
            onPress={() => setExplained((was) => !was)}
            accessibilityState={{ expanded: explained }}
            style={[linkRow, { borderTopWidth: 0 }]}
          >
            <Text
              style={[theme.text.body, { flex: 1, color: theme.color.ink }]}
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
            <View
              style={{
                marginLeft: theme.space.lg,
                paddingRight: theme.space.lg,
                paddingBottom: 14,
                gap: 8,
              }}
            >
              <Text style={paragraph}>
                {t(
                  fromWatch
                    ? "details.activity.burnWatch"
                    : offered
                      ? "details.activity.burnProfile"
                      : "details.activity.burnTypicalDay",
                  {
                    resting: formatKcal(resting),
                    usual: formatKcal(usual),
                    store,
                  }
                )}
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
          )}
          <Tap
            dim={false}
            onPress={() => router.push("/settings/profile")}
            style={linkRow}
          >
            <Text
              style={[
                theme.text.body,
                { flex: 1, color: theme.color.accentText },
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
            <Tap
              dim={false}
              disabled={busy}
              onPress={() => void now()}
              accessibilityState={{ busy }}
              style={linkRow}
            >
              <View style={{ flex: 1 }}>
                <Text
                  style={[theme.text.body, { color: theme.color.accentText }]}
                >
                  {t("details.activity.sync", { store })}
                </Text>
                <Text
                  style={[
                    theme.text.caption,
                    { color: theme.color.inkSecondary },
                  ]}
                >
                  {synced === null
                    ? t("details.activity.neverSynced", { store })
                    : syncedLine(t, synced, checkedAt)}
                </Text>
              </View>
              {busy && <ActivityIndicator color={theme.color.inkSecondary} />}
            </Tap>
          )}
        </View>
      </ScrollView>
    </View>
  );
}
