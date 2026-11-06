import { Tap } from '@/components/Tap';
import { SheetHeader } from '@/components/SheetHeader';
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { router } from 'expo-router';
import Svg, { Line as SvgLine } from 'react-native-svg';
import { useTheme } from '@/theme/useTheme';
import { useDayStore, todayKey } from '@/store/day';
import { lastSyncedAt, syncHealth } from '@/health/auto-sync';
import { formatKcal } from '@/lib/format';
import { useMeStore } from '@/store/me';
import { Icon } from '@/components/Icon';
import { MIN_BUDGET_KCAL, WATCH_CREDIT } from '@gloups/contracts';

const STORE = 'Apple Santé';
const DAY_MONTH = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'long' });

function ago(date: Date, now: Date): string {
  const minutes = Math.round((now.getTime() - date.getTime()) / 60000);
  if (minutes < 1) return "à l'instant";
  if (minutes < 60) return `il y a ${minutes}\u00a0min`;

  const hours = Math.round(minutes / 60);
  if (hours < 24) return `il y a ${hours}\u00a0h`;
  return DAY_MONTH.format(date);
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
      <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 12 }}>
        <Text style={[theme.text.body, { flex: 1, color: theme.color.ink }]}>{label}</Text>
        <Text style={[theme.text.body, { color: sign === undefined ? theme.color.ink : theme.color.inkSecondary }]}>
          {`${sign ?? ''}${value}\u00a0cal`}
        </Text>
      </View>
      {detail !== undefined && (
        <Text style={[theme.text.caption, { marginTop: 2, color: theme.color.inkSecondary }]}>{detail}</Text>
      )}
      {children}
    </View>
  );
}

const CHART_HEIGHT = 64;
const WEEKDAY = new Intl.DateTimeFormat('fr-FR', { weekday: 'long', timeZone: 'UTC' });

function weekday(date: string): string {
  return WEEKDAY.format(new Date(`${date}T12:00:00.000Z`));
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
function Fortnight({ days, today, usual }: { days: ChartDay[]; today: ChartDay; usual: number }) {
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
        {`${picked === days.length ? "Aujourd'hui" : weekday(shown.date)} · ${formatKcal(shown.activeKcal)}\u00a0cal${
          picked !== days.length && !shown.worn ? ', montre pas portée' : ''
        }`}
      </Text>
      <View style={{ height: CHART_HEIGHT, flexDirection: 'row', alignItems: 'flex-end', gap: 3 }}>
        {all.map((day, index) => {
          const isToday = index === days.length;
          return (
            <Tap
              key={day.date}
              onPress={() => setChosen(isToday ? null : index)}
              accessibilityLabel={`${isToday ? "Aujourd'hui" : weekday(day.date)}, ${formatKcal(day.activeKcal)} calories`}
              accessibilityState={{ selected: index === picked }}
              style={{ flex: 1, height: CHART_HEIGHT, justifyContent: 'flex-end' }}
            >
              <View
                style={{
                  height: Math.max(3, (day.activeKcal / top) * CHART_HEIGHT),
                  borderRadius: 3,
                  backgroundColor: day.worn ? theme.color.accent : theme.color.track,
                  opacity: index === picked || isToday || !day.worn ? 1 : 0.5,
                }}
              />
            </Tap>
          );
        })}
        {/* iOS draws no dashed border on a single side, so the dash is an SVG line. */}
        <Svg pointerEvents="none" width="100%" height={2} style={{ position: 'absolute', left: 0, bottom: (usual / top) * CHART_HEIGHT - 1 }}>
          <SvgLine x1="0" x2="100%" y1={1} y2={1} stroke={theme.color.inkSecondary} strokeWidth={1} strokeDasharray="2 3" />
        </Svg>
      </View>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
        <Text style={[theme.text.caption, { fontSize: 12, color: theme.color.inkSecondary }]}>il y a 14 jours</Text>
        <Text style={[theme.text.caption, { fontSize: 12, color: theme.color.inkSecondary }]}>aujourd&apos;hui</Text>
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
    <View style={{ height: 10, borderRadius: 999, overflow: 'hidden', flexDirection: 'row', backgroundColor: theme.color.track }}>
      <View style={{ position: 'absolute', left: `${usualShare * 100}%`, right: 0, top: 0, bottom: 0, backgroundColor: theme.color.positiveSoft }} />
      <View style={{ width: `${Math.min(doneShare, usualShare) * 100}%`, backgroundColor: theme.color.positive }} />
      {doneShare > usualShare && (
        <View style={{ width: `${(doneShare - usualShare) * 100}%`, backgroundColor: theme.color.positiveText }} />
      )}
      <View style={{ position: 'absolute', left: `${usualShare * 100}%`, top: 0, bottom: 0, width: 2, marginLeft: -1, backgroundColor: theme.color.card }} />
    </View>
  );
}

/**
 * The one page where the objective is explained, as the addition it is. The
 * day screen shows a figure and this says where it comes from: a number nobody
 * can trace is a number nobody acts on.
 */
export default function ActivityScreen() {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const summary = useDayStore((state) => state.summary);
  const profile = useMeStore((state) => state.profile);
  const [synced, setSynced] = useState<Date | null>(null);
  const [busy, setBusy] = useState(false);
  const [explained, setExplained] = useState(false);

  const refresh = useCallback(async () => {
    setSynced(await lastSyncedAt());
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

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
  const fromWatch = summary?.usualSource === 'watch';
  const bonus = summary?.objectiveSource === 'measured' ? Math.max(0, moving - usual) : 0;
  const rate = profile?.rateKgPerWeek === undefined ? null : String(profile.rateKgPerWeek).replace('.', ',');
  // A day so frugal the clinical floor had to lift it: without this line the
  // addition would not reach the figure on the card.
  const lifted = Math.max(0, objective - (resting + moving + delta + adjust));
  // What is left to move, said as a walk: a brisk one burns about 2.5 MET past rest,
  // 2.5 x 3.5 x kg / 200 kcal a minute, rounded to five minutes.
  const walkMinutes =
    profile === null || until <= 0 ? null : Math.max(5, Math.round(until / ((2.5 * 3.5 * profile.weightKg) / 200) / 5) * 5);
  const walk =
    walkMinutes === null
      ? null
      : walkMinutes < 60
        ? `${walkMinutes}\u00a0min`
        : `${Math.floor(walkMinutes / 60)}\u00a0h${walkMinutes % 60 === 0 ? '' : `\u00a0${String(walkMinutes % 60).padStart(2, '0')}`}`;
  const card = { marginTop: theme.space.md, backgroundColor: theme.color.card, borderRadius: theme.radius.card, overflow: 'hidden' } as const;
  const linkRow = {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginLeft: theme.space.lg,
    paddingRight: theme.space.lg,
    paddingVertical: 11,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: theme.color.line,
  } as const;
  const paragraph = [theme.text.label, { ...theme.font.body, color: theme.color.inkSecondary }];

  return (
    <View style={{ flex: 1, backgroundColor: theme.color.background }}>
      <SheetHeader onClose={() => router.back()} />

      <ScrollView contentContainerStyle={{ paddingHorizontal: theme.space.screen, paddingBottom: insets.bottom + 24 }}>
        <Text accessibilityRole="header" style={[theme.text.title, { paddingHorizontal: theme.space.xs, color: theme.color.ink }]}>
          {`D'où viennent tes ${formatKcal(objective)}\u00a0cal`}
        </Text>

        <View style={card}>
          <Line first label="Ton corps dépense" value={formatKcal(resting + usual)} />
          {delta !== 0 && (
            <Line
              label={
                rate === null
                  ? delta < 0
                    ? 'Pour perdre du poids'
                    : 'Pour prendre du poids'
                  : `Pour ${delta < 0 ? 'perdre' : 'prendre'} ${rate}\u00a0kg par semaine`
              }
              value={formatKcal(Math.abs(delta))}
              sign={delta < 0 ? '− ' : '+ '}
            />
          )}
          {adjust !== 0 && (
            <Line
              label="Ajustement"
              detail="Revu toutes les 2 semaines d'après ta balance."
              value={formatKcal(Math.abs(adjust))}
              sign={adjust < 0 ? '− ' : '+ '}
            >
              <Tap
                onPress={() => void useDayStore.getState().undoAdjustment()}
                style={{ minHeight: 44, justifyContent: 'center', alignSelf: 'flex-start' }}
              >
                <Text style={[theme.text.label, { color: theme.color.accentText }]}>Revenir à l&apos;objectif précédent</Text>
              </Tap>
            </Line>
          )}
          {lifted > 0 && <Line label="Plancher de sécurité" value={formatKcal(lifted)} sign="+ " />}
          {bonus > 0 && <Line label="Bougé en plus aujourd'hui" value={formatKcal(bonus)} sign="+ " />}
          <View
            accessible
            accessibilityLabel={`Égal ton objectif du jour\u00a0: ${formatKcal(objective)} calories`}
            style={[linkRow, { alignItems: 'baseline' }]}
          >
            <Text style={[theme.text.bodyStrong, { flex: 1, fontWeight: '700', color: theme.color.ink }]}>= Ton objectif du jour</Text>
            <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.6} style={[theme.text.body, { flexShrink: 1, color: theme.color.inkSecondary }]}>
              <Text style={[theme.text.figure, { color: theme.color.ink }]}>{formatKcal(objective)}</Text>
              {'\u00a0cal'}
            </Text>
          </View>
        </View>

        {fromWatch ? (
          <View style={[card, { padding: theme.space.lg, gap: 10 }]}>
            <Text style={[theme.text.bodyStrong, { color: theme.color.ink }]}>
              {bonus > 0 ? (
                <>
                  {'Ton objectif du jour monte\u00a0: '}
                  <Text style={{ color: theme.color.positiveText }}>{`+ ${formatKcal(bonus)}\u00a0cal à manger`}</Text>
                  {'.'}
                </>
              ) : until > 0 ? (
                <>
                  {'Encore '}
                  <Text style={{ color: theme.color.positiveText }}>
                    {walk === null ? `${formatKcal(until)}\u00a0cal à bouger` : `${walk} de marche`}
                  </Text>
                  {' et ton objectif du jour commence à monter.'}
                </>
              ) : (
                `Au-delà de ${formatKcal(usual)}\u00a0cal bougées, ton objectif du jour monte.`
              )}
            </Text>
            <Road done={done} usual={usual} />
            <Text style={[theme.text.caption, { marginTop: -4, color: theme.color.inkSecondary }]}>
              {`${formatKcal(done)}\u00a0cal bougées sur ${formatKcal(usual)}\u00a0cal d'habitude`}
            </Text>
          </View>
        ) : (
          <View style={[card, { padding: theme.space.lg }]}>
            <Text style={paragraph}>
              Avec une montre, tes journées actives font monter ton objectif.
            </Text>
          </View>
        )}

        {fromWatch && summary !== null && (
          <View style={[card, { padding: theme.space.lg, gap: 10 }]}>
            <View accessible accessibilityLabel={`Ta moyenne bougée\u00a0: ${formatKcal(usual)} calories par jour`}>
              <Text style={[theme.text.caption, { color: theme.color.inkSecondary }]}>Ta moyenne bougée</Text>
              <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.6} style={[theme.text.body, { color: theme.color.inkSecondary }]}>
                <Text style={[theme.text.figure, { color: theme.color.ink }]}>{formatKcal(usual)}</Text>
                {'\u00a0cal par jour'}
              </Text>
            </View>
            <Fortnight
              days={summary.recentActivity}
              today={{ date: 'today', activeKcal: done, worn: true }}
              usual={usual}
            />
            {summary.recentActivity.some((day) => !day.worn) && (
              <Text style={[theme.text.caption, { fontSize: 12, color: theme.color.inkSecondary }]}>
                Les jours sans montre ne comptent pas.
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
            <Text style={[theme.text.body, { flex: 1, color: theme.color.ink }]}>Comment c&apos;est calculé</Text>
            <View style={{ transform: [{ rotate: explained ? '90deg' : '0deg' }] }}>
              <Icon name="chevron" color={theme.color.inkTertiary} size={14} weight="bold" />
            </View>
          </Tap>
          {explained && (
            <View style={{ marginLeft: theme.space.lg, paddingRight: theme.space.lg, paddingBottom: 14, gap: 8 }}>
              <Text style={paragraph}>
                {`Ta dépense\u00a0: ton corps au repos (${formatKcal(resting)}\u00a0cal, d'après ton sexe, ton âge, ta taille et ton poids), plus ${
                  fromWatch
                    ? `ce que tu bouges d'habitude (${formatKcal(usual)}\u00a0cal, ta moyenne ${STORE} des 14 derniers jours).`
                    : `une journée ordinaire (${formatKcal(usual)}\u00a0cal, d'après ton profil, le temps d'avoir une semaine de montre).`
                }`}
              </Text>
              {delta !== 0 && (
                <Text style={paragraph}>
                  {`1\u00a0kg de graisse vaut environ 7\u202f700\u00a0cal. Réparti sur 7 jours, ton rythme fait ${formatKcal(Math.abs(delta))}\u00a0cal par jour.`}
                </Text>
              )}
              {profile !== null && (
                <Text style={paragraph}>
                  {`Plancher de sécurité\u00a0: Gloups ne prescrit jamais moins de ${formatKcal(MIN_BUDGET_KCAL[profile.sex])}\u00a0cal par jour, quel que soit le rythme visé.`}
                </Text>
              )}
              {fromWatch && (
                <Text style={paragraph}>
                  {`Au-delà de ta journée habituelle, chaque 100\u00a0cal bougées t'en donnent ${formatKcal(100 * WATCH_CREDIT)}\u00a0cal à manger\u00a0: les montres surestiment souvent l'effort.`}
                </Text>
              )}
            </View>
          )}
          <Tap dim={false} onPress={() => router.push('/settings/profile')} style={linkRow}>
            <Text style={[theme.text.body, { flex: 1, color: theme.color.accentText }]}>Changer mon objectif</Text>
            <Icon name="chevron" color={theme.color.inkTertiary} size={14} weight="bold" />
          </Tap>
          <Tap
            dim={false}
            disabled={busy}
            onPress={() => void now()}
            accessibilityState={{ busy }}
            style={linkRow}
          >
            <View style={{ flex: 1 }}>
              <Text style={[theme.text.body, { color: theme.color.accentText }]}>{`Relire ${STORE}`}</Text>
              <Text style={[theme.text.caption, { color: theme.color.inkSecondary }]}>
                {synced === null ? `Jamais lu depuis ${STORE}.` : `Lu ${ago(synced, new Date())}.`}
              </Text>
            </View>
            {busy && <ActivityIndicator color={theme.color.inkSecondary} />}
          </Tap>
        </View>
      </ScrollView>
    </View>
  );
}
