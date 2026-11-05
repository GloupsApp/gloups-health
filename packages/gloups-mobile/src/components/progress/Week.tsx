import { Tap } from '@/components/Tap';
import { memo, useState } from 'react';
import { Text, View } from 'react-native';
import Svg, { Line, Path } from 'react-native-svg';
import { RECAP_MIN_DAYS, type MealType, type Progress, type WeekRecap } from '@gloups/contracts';
import { useTheme } from '@/theme/useTheme';
import { formatKcal } from '@/lib/format';
import { formatKg, formatShortDay } from '@/lib/progress-format';

const LETTERS = ['L', 'M', 'M', 'J', 'V', 'S', 'D'];
const DAY_NAMES = ['lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi', 'dimanche'];
const BARS_HEIGHT = 72;

const STRENGTH: Record<NonNullable<WeekRecap['strength']>, string> = {
  protein_best: 'ta meilleure semaine en protéines du mois.',
  all_logged: '7 jours notés sur 7.',
  on_target: 'une moyenne dans ton objectif du jour.',
  better_trend: "ton poids moyen va mieux que la semaine d'avant.",
};

const MOMENT: Record<MealType, string> = {
  breakfast: 'le petit-déjeuner',
  lunch: 'le déjeuner',
  dinner: 'le dîner',
  snack: 'la collation',
};

function suggestion(recap: WeekRecap): string | null {
  switch (recap.suggestion) {
    case 'hunger_snack':
      return 'une collation, les soirs de faim tombent les jours sans.';
    case 'hunger_protein':
      return 'plus de protéines dans la journée, les soirs de faim tombent les jours où elles manquent.';
    case 'hunger':
      return 'un déjeuner plus copieux, pour arriver au soir sans faim.';
    case 'gaps':
      return "même approximatif, un repas noté vaut mieux qu'un trou.";
    case 'over_budget':
      return `${MOMENT[recap.suggestionMoment ?? 'dinner']} pèse le plus, c'est là qu'une portion plus petite compte.`;
    default:
      return null;
  }
}

/**
 * The week in progress, and on Monday the one just gone, read once. The other
 * days the recap is one tap away.
 */
export const Week = memo(function Week({ progress, proteinTargetG }: { progress: Progress; proteinTargetG: number }) {
  const theme = useTheme();
  const { week, recap } = progress;
  const today = progress.month[progress.month.length - 1].date;
  const monday = week.days[0].date === today;
  const [showRecap, setShowRecap] = useState(monday);

  if (showRecap && recap !== null) {
    return <Recap recap={recap} onBack={monday ? null : () => setShowRecap(false)} />;
  }

  const past = week.days.filter((day) => day.date <= today);
  const empty = past.every((day) => !day.logged);
  const counted = past.filter((day) => day.logged && day.complete && day.date !== today);
  const protein = counted.length === 0 ? null : Math.round(counted.reduce((total, day) => total + day.proteinG, 0) / counted.length);
  const tallest = Math.max(week.budgetKcal, ...week.days.map((day) => day.consumedKcal)) || 1;
  const scale = BARS_HEIGHT / tallest;
  const moved = past.filter((day) => day.movedBonusKcal > 0);
  const earned = moved.reduce((total, day) => total + day.movedBonusKcal, 0);
  const spoken = past
    .map((day, index) =>
      day.logged
        ? `${DAY_NAMES[index]} ${formatKcal(day.consumedKcal)} calories${day.consumedKcal > day.budgetKcal ? ", au-dessus de l'objectif du jour" : ''}`
        : `${DAY_NAMES[index]} rien de noté`,
    )
    .join(', ');

  return (
    <View style={{ backgroundColor: theme.color.card, borderRadius: theme.radius.card, borderCurve: 'continuous', padding: theme.space.lg, gap: theme.space.md }}>
      {week.averageKcal > 0 && (
        <Text style={[theme.text.caption, { color: theme.color.inkSecondary }]}>
          En moyenne{' '}
          <Text style={{ ...theme.font.bodyHeavy, color: theme.color.ink }}>{`${formatKcal(week.averageKcal)}\u00a0cal`}</Text>
          {` par jour, objectif ${formatKcal(week.budgetKcal)}`}
        </Text>
      )}

      {empty ? (
        <Text numberOfLines={1} adjustsFontSizeToFit style={[theme.text.label, { ...theme.font.body, color: theme.color.inkSecondary }]}>
          Ta semaine se dessine dès ton premier repas.
        </Text>
      ) : (
        <View
          accessible
          accessibilityRole="image"
          accessibilityLabel={`Calories de la semaine, objectif du jour ${formatKcal(week.budgetKcal)}\u00a0: ${spoken}`}
          style={{ gap: 6 }}
        >
          <View style={{ height: BARS_HEIGHT }}>
            <View style={{ flex: 1, flexDirection: 'row', alignItems: 'flex-end' }}>
              {week.days.map((day) => {
                const ahead = day.date > today;
                return (
                  <View key={day.date} style={{ flex: 1, alignItems: 'center' }}>
                    <View
                      style={
                        ahead
                          ? { width: 14, height: 6, borderRadius: 2, borderWidth: 1, borderStyle: 'dashed', borderColor: theme.color.line }
                          : {
                              width: 14,
                              height: day.logged ? Math.max(4, day.consumedKcal * scale) : 6,
                              borderTopLeftRadius: 4,
                              borderTopRightRadius: 4,
                              borderBottomLeftRadius: 2,
                              borderBottomRightRadius: 2,
                              backgroundColor: day.logged ? theme.color.accent : theme.color.track,
                            }
                      }
                    />
                  </View>
                );
              })}
            </View>
            {/* The objective rule sits over the bars; iOS draws no dashed border on a single side, so the dash is an SVG line. */}
            <Svg width="100%" height={2} style={{ position: 'absolute', left: 0, bottom: week.budgetKcal * scale - 1 }}>
              <Line x1="0" x2="100%" y1={1} y2={1} stroke={theme.color.inkSecondary} strokeWidth={1.5} strokeDasharray="4 4" />
            </Svg>
          </View>
          <View style={{ flexDirection: 'row' }}>
            {week.days.map((day, index) => (
              <Text
                key={day.date}
                style={{
                  flex: 1,
                  textAlign: 'center',
                  ...theme.font.bodyHeavy,
                  fontSize: 11,
                  lineHeight: 13,
                  color: day.date === today ? theme.color.accentText : theme.color.inkSecondary,
                  // Today is marked by more than its colour.
                  textDecorationLine: day.date === today ? 'underline' : 'none',
                }}
              >
                {LETTERS[index]}
              </Text>
            ))}
          </View>
        </View>
      )}

      {earned > 0 && (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: theme.color.positiveSoft, borderRadius: 16, padding: 12 }}>
          <View style={{ width: 28, height: 28, borderRadius: 999, backgroundColor: theme.color.positive, alignItems: 'center', justifyContent: 'center' }}>
            <Svg width={14} height={14} viewBox="0 0 24 24" fill={theme.color.onPrimary}>
              <Path d="M13 3 5 14h6l-1 7 8-11h-6z" />
            </Svg>
          </View>
          <View style={{ flex: 1, gap: 1 }}>
            <Text style={{ ...theme.font.bodyHeavy, fontSize: 14, color: theme.color.positiveText }}>
              {`+ ${formatKcal(earned)}\u00a0cal gagnées en bougeant`}
            </Text>
            <Text style={{ ...theme.font.bodyBold, fontSize: 12.5, color: theme.color.positiveText }}>
              {`${moved.length} jour${moved.length > 1 ? 's' : ''} au-dessus de ton habitude`}
            </Text>
          </View>
        </View>
      )}

      {(protein !== null || recap !== null) && (
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <Text style={{ ...theme.font.bodyBold, fontSize: 13, color: theme.color.inkOnSurface }}>
            {protein === null ? '' : `Protéines ${protein} / ${Math.round(proteinTargetG)}\u00a0g`}
          </Text>
          {recap !== null && (
            <Tap onPress={() => setShowRecap(true)} style={{ minHeight: 44, justifyContent: 'center' }}>
              <Text style={{ ...theme.font.bodyHeavy, fontSize: 13, color: theme.color.accentText }}>Résumé de la semaine</Text>
            </Tap>
          )}
        </View>
      )}
    </View>
  );
});

function Recap({ recap, onBack }: { recap: WeekRecap; onBack: (() => void) | null }) {
  const theme = useTheme();
  const thin = recap.completeDays < RECAP_MIN_DAYS;
  const tip = suggestion(recap);
  const previous = recap.previous.filter((value): value is number => value !== null);
  const line = (label: string, text: string) => (
    <Text style={{ ...theme.font.bodyBold, fontSize: 13.5, lineHeight: 19, color: theme.color.ink }}>
      <Text style={{ ...theme.font.bodyHeavy }}>{`${label}\u00a0: `}</Text>
      {text}
    </Text>
  );

  return (
    <View style={{ backgroundColor: theme.color.card, borderRadius: theme.radius.card, borderCurve: 'continuous', padding: theme.space.lg, gap: theme.space.sm }}>
      <View style={{ flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between' }}>
        <Text style={{ ...theme.font.bodyHeavy, fontSize: 13, color: theme.color.inkSecondary }}>
          {`Ta semaine du ${formatShortDay(recap.weekOf)}`}
        </Text>
        <Text style={{ ...theme.font.bodyHeavy, fontSize: 13, color: theme.color.inkTertiary }}>
          {`${recap.loggedDays} jour${recap.loggedDays > 1 ? 's' : ''} sur 7`}
        </Text>
      </View>

      {thin ? (
        <Text style={{ ...theme.font.bodyBold, fontSize: 13.5, lineHeight: 19, color: theme.color.inkOnSurface }}>
          Trop peu de jours notés pour un résumé.
        </Text>
      ) : (
        <>
          {recap.trendDeltaKg !== null && (
            <Text style={{ ...theme.font.displayHeavy, fontSize: 24, color: theme.color.ink }}>
              {`${formatKg(recap.trendDeltaKg, true)}\u00a0kg sur ton poids moyen`}
            </Text>
          )}
          <Text style={{ ...theme.font.bodyBold, fontSize: 13.5, lineHeight: 19, color: theme.color.inkOnSurface }}>
            {`En moyenne ${formatKcal(recap.averageKcal)}\u00a0cal par jour, objectif ${formatKcal(recap.budgetKcal)}.${
              recap.hungryEvenings === 0 ? '' : ` ${recap.hungryEvenings} soir${recap.hungryEvenings > 1 ? 's' : ''} de faim.`
            }`}
          </Text>
          {recap.strength !== null && line('Le point fort', STRENGTH[recap.strength])}
          {tip !== null && line('À essayer', tip)}
        </>
      )}

      {previous.length > 0 && (
        <Text style={{ ...theme.font.bodyBold, fontSize: 12.5, color: theme.color.inkTertiary }}>
          {`Semaines d'avant\u00a0: ${previous.map((value) => formatKg(value, true)).join(' · ')}`}
        </Text>
      )}
      {onBack !== null && (
        <Tap onPress={onBack} style={{ minHeight: 44, justifyContent: 'center', alignSelf: 'flex-start' }}>
          <Text style={{ ...theme.font.bodyHeavy, fontSize: 13, color: theme.color.accentText }}>Semaine en cours</Text>
        </Tap>
      )}
    </View>
  );
}
