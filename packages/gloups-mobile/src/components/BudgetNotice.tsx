import { Tap } from '@/components/Tap';
import { Text, View } from 'react-native';
import { router } from 'expo-router';
import type { DaySummary } from '@gloups/contracts';
import { useTheme } from '@/theme/useTheme';
import { formatCalories } from '@/lib/format';
import { formatKg } from '@/lib/progress-format';
import { Icon } from '@/components/Icon';

/**
 * What the fortnight review did, said once on the day screen. The objective
 * moves on its own because a figure nobody validates is a figure that stays
 * wrong, but it never moves quietly: this says what changed, why, and puts the
 * calories back on one tap.
 */
export function BudgetNotice({
  adjustment,
  onSeen,
  onUndo,
}: {
  adjustment: NonNullable<DaySummary['adjustment']>;
  onSeen: () => void;
  onUndo: () => void;
}) {
  const theme = useTheme();
  const removed = adjustment.deltaKcal < 0;
  // The pace chosen, as the profile offers it; the pace measured, as Progrès shows it.
  const asked = String(Math.abs(adjustment.askedKgPerWeek)).replace('.', ',');
  const observed = formatKg(Math.abs(adjustment.observedKgPerWeek));
  const hungry = adjustment.hungryDays;

  // held is the review where the weight allowed a deeper cut and the evenings
  // did not, strained the one where the rate itself is what has to give, and
  // under_floor the one where the days eaten are too thin, not the objective.
  const said =
    adjustment.verdict === 'adjusted'
      ? {
          title: `Nouvel objectif du jour\u00a0: ${formatCalories(adjustment.budgetKcal)}`,
          body:
            adjustment.askedKgPerWeek === 0
              ? `Ton poids bougeait de ${observed}\u00a0kg par semaine.`
              : `Tu ${adjustment.observedKgPerWeek < 0 ? 'perdais' : 'prenais'} ${observed}\u00a0kg par semaine au lieu de ${asked}.`,
        }
      : adjustment.verdict === 'under_floor'
        ? {
            title: `Tu peux manger jusqu'à ${formatCalories(adjustment.budgetKcal)}`,
            body: `Tu perds ${observed}\u00a0kg par semaine, trop vite pour ton muscle.`,
          }
        : adjustment.verdict === 'held'
          ? {
              title: `Objectif du jour inchangé\u00a0: ${formatCalories(adjustment.budgetKcal)}`,
              body: `Tu as eu faim ${hungry} soirs, baisser encore serait intenable.`,
            }
          : {
              title: `Objectif du jour inchangé\u00a0: ${formatCalories(adjustment.budgetKcal)}`,
              body: `Tu as eu faim ${hungry} soirs, ralentis un peu.`,
            };

  const tint = adjustment.verdict === 'adjusted' ? theme.color.positiveText : theme.color.accentText;
  const button = {
    flex: 1,
    minHeight: 44,
    paddingHorizontal: theme.space.sm,
    borderRadius: theme.radius.pill,
    backgroundColor: theme.color.surface,
    alignItems: 'center',
    justifyContent: 'center',
  } as const;

  return (
    <View
      style={{
        marginTop: theme.space.lg,
        marginHorizontal: theme.space.screen,
        backgroundColor: theme.color.card,
        borderRadius: theme.radius.card,
        padding: theme.space.lg,
      }}
    >
      <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: theme.space.md }}>
        <View
          style={{
            width: 32,
            height: 32,
            borderRadius: 16,
            backgroundColor: adjustment.verdict === 'adjusted' ? theme.color.positiveSoft : theme.color.surface,
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <Icon
            name={adjustment.verdict !== 'adjusted' ? 'exclamation' : removed ? 'minus' : 'plus'}
            size={15}
            weight="bold"
            color={tint}
          />
        </View>
        <View style={{ flex: 1, gap: 3 }}>
          <Text style={[theme.text.label, { color: theme.color.ink }]}>{said.title}</Text>
          <Text style={[theme.text.caption, { color: theme.color.inkSecondary }]}>{said.body}</Text>
        </View>
      </View>

      <View style={{ flexDirection: 'row', gap: theme.space.sm, marginTop: theme.space.md }}>
        <Tap onPress={onSeen} style={button}>
          <Text numberOfLines={1} adjustsFontSizeToFit style={[theme.text.meta, { color: theme.color.ink }]}>
            Compris
          </Text>
        </Tap>
        {adjustment.verdict === 'adjusted' ? (
          <Tap onPress={onUndo} accessibilityHint="Remet l'objectif du jour d'avant" style={button}>
            <Text numberOfLines={1} adjustsFontSizeToFit style={[theme.text.meta, { color: theme.color.ink }]}>
              Garder l&apos;ancien
            </Text>
          </Tap>
        ) : adjustment.verdict === 'under_floor' ? null : (
          /* Nothing to undo: what this fortnight suggests is a gentler rate. */
          <Tap
            onPress={() => router.push('/settings/profile')}
            accessibilityHint="Ouvre ton profil pour viser un rythme plus doux"
            style={button}
          >
            <Text numberOfLines={1} adjustsFontSizeToFit style={[theme.text.meta, { color: theme.color.ink }]}>
              Ralentir
            </Text>
          </Tap>
        )}
        <Tap
          onPress={() => router.push('/activity')}
          accessibilityHint="Explique comment ta dépense et ton objectif du jour sont lus"
          style={button}
        >
          <Text numberOfLines={1} adjustsFontSizeToFit style={[theme.text.meta, { color: theme.color.accentText }]}>
            Pourquoi
          </Text>
        </Tap>
      </View>
    </View>
  );
}
