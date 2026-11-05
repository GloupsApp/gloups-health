import { AskCoach } from '@/components/AskCoach';
import { memo, useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Svg, { Line } from 'react-native-svg';
import { Icon } from '@/components/Icon';
import { Segmented } from './Segmented';
import type { Progress } from '@gloups/contracts';
import { useTheme } from '@/theme/useTheme';
import { formatKcal } from '@/lib/format';
import { barHeights } from '@/store/progress';

const TARGET_HEIGHT = 60;

interface Targets {
  proteinTargetG: number;
  carbTargetG: number;
  fatTargetG: number;
  fiberTargetG: number;
}

/** What most people never open: the macros and the days one by one, folded away. */
export const Details = memo(function Details({ progress, targets }: { progress: Progress; targets: Targets }) {
  const theme = useTheme();
  const [open, setOpen] = useState(false);
  const [span, setSpan] = useState<7 | 30>(7);

  // Days before the install were never written: they are left out, and so is a span that would show them.
  const since = useMemo(
    () => progress.month.filter((day) => day.date >= progress.startedOn),
    [progress.month, progress.startedOn],
  );
  const days = useMemo(() => since.slice(-span), [since, span]);
  const logged = useMemo(() => days.filter((day) => day.logged), [days]);
  const target = useMemo(() => Math.round(days.reduce((total, day) => total + day.budgetKcal, 0) / days.length), [days]);

  // Nothing written since the install: no averages or bars to fold away.
  if (!since.some((day) => day.logged)) return null;

  const lines = [
    { key: 'proteinG' as const, colour: theme.color.protein, label: 'Protéines', target: targets.proteinTargetG },
    { key: 'carbG' as const, colour: theme.color.carb, label: 'Glucides', target: targets.carbTargetG },
    { key: 'fatG' as const, colour: theme.color.fat, label: 'Lipides', target: targets.fatTargetG },
    { key: 'fiberG' as const, colour: theme.color.fiber, label: 'Fibres', target: targets.fiberTargetG },
  ];

  return (
    <View style={{ marginTop: 22, backgroundColor: theme.color.card, borderRadius: theme.radius.card, borderCurve: 'continuous', overflow: 'hidden' }}>
      <Pressable
        onPress={() => setOpen(!open)}
        accessibilityRole="button"
        accessibilityLabel={open ? 'Replier les détails' : 'Voir les détails'}
        accessibilityState={{ expanded: open }}
        style={({ pressed }) => [
          { minHeight: 48, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: theme.space.lg },
          pressed && { backgroundColor: theme.color.surface },
        ]}
      >
        <Text style={[theme.text.body, { color: theme.color.ink }]}>Macros et calories par jour</Text>
        <View style={{ transform: [{ rotate: open ? '180deg' : '0deg' }] }}>
          <Icon name="chevronDown" size={14} weight="bold" color={theme.color.inkTertiary} />
        </View>
      </Pressable>

      {open && (
        <View
          style={{
            marginLeft: theme.space.lg,
            paddingRight: theme.space.lg,
            paddingTop: theme.space.md,
            paddingBottom: theme.space.lg,
            gap: 14,
            borderTopWidth: StyleSheet.hairlineWidth,
            borderTopColor: theme.color.line,
          }}
        >
          {since.length > 7 && (
            <Segmented
              options={([7, 30] as const).map((window) => ({
                key: window,
                label: `${Math.min(window, since.length)} jours`,
                accessibilityLabel: `${Math.min(window, since.length)} jours`,
              }))}
              value={span}
              onChange={setSpan}
            />
          )}

          {lines.map((line) => {
            const average = logged.length === 0 ? 0 : logged.reduce((total, day) => total + day[line.key], 0) / logged.length;
            const share = line.target === 0 ? 0 : Math.min(1, average / line.target);
            return (
              <View key={line.key} style={{ gap: 5 }}>
                <View style={{ flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between' }}>
                  <Text style={{ ...theme.font.bodyHeavy, fontSize: 13, color: theme.color.inkSecondary }}>{line.label}</Text>
                  <Text style={{ ...theme.font.display, fontSize: 15, color: theme.color.ink }}>
                    {`${Math.round(average)} / ${Math.round(line.target)}\u00a0g`}
                  </Text>
                </View>
                <View style={{ height: 6, borderRadius: 999, backgroundColor: theme.color.surface, overflow: 'hidden' }}>
                  <View style={{ width: `${share * 100}%`, height: '100%', backgroundColor: line.colour }} />
                </View>
              </View>
            );
          })}

          <View style={{ gap: 6 }}>
            <View style={{ flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between' }}>
              <Text style={{ ...theme.font.bodyHeavy, fontSize: 13, color: theme.color.inkSecondary }}>Calories, jour par jour</Text>
              <Text style={{ ...theme.font.bodyHeavy, fontSize: 13, color: theme.color.inkTertiary }}>{`objectif ${formatKcal(target)}`}</Text>
            </View>
            <View style={{ height: TARGET_HEIGHT + 24, justifyContent: 'flex-end' }}>
              <Svg width="100%" height={2} style={{ position: 'absolute', left: 0, bottom: TARGET_HEIGHT - 1, zIndex: 1 }}>
                <Line x1="0" x2="100%" y1={1} y2={1} stroke={theme.color.inkSecondary} strokeWidth={1.5} strokeDasharray="4 4" />
              </Svg>
              <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: days.length <= 7 ? 6 : 2 }}>
                {barHeights(days, TARGET_HEIGHT, target).map((height, index) => (
                  <View
                    key={days[index].date}
                    style={{
                      flex: 1,
                      height: Math.min(TARGET_HEIGHT + 24, Math.max(height, days[index].logged ? 3 : 8)),
                      borderRadius: days.length <= 7 ? 8 : 3,
                      backgroundColor: days[index].logged ? theme.color.accent : theme.color.track,
                    }}
                  />
                ))}
              </View>
            </View>
          </View>

          <AskCoach question="Comment évolue mon poids ces dernières semaines, et qu'est-ce que je pourrais ajuster&#8239;?" />
        </View>
      )}
    </View>
  );
});
