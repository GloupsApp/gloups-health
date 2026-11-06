import { Tap } from '@/components/Tap';
import { useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { router, useLocalSearchParams } from 'expo-router';
import { Button } from '@/components/Button';
import { Eyebrow } from '@/components/Eyebrow';
import { Icon } from '@/components/Icon';
import { SheetHeader } from '@/components/SheetHeader';
import type { NutrientKey } from '@gloups/contracts';
import { useTheme } from '@/theme/useTheme';
import { useProductStore } from '@/store/product';
import { NUTRIENT_LABEL, NUTRIENT_SCALE, NUTRIENT_WHAT } from '@/lib/nutrients';

const LEVEL_WORD = { low: 'Faible', moderate: 'Moyen', high: 'Élevé' } as const;
const THUMB = 22;

/**
 * Why a nutrient was called high or low, with the two marks it was judged
 * against and where this product sits between them.
 */
export default function NutrientScreen() {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const { key } = useLocalSearchParams<{ key: string }>();
  const product = useProductStore((state) => state.product);
  const [explained, setExplained] = useState(false);

  const finding = product?.nutrients.find((one) => one.key === key) ?? null;

  if (product === null || finding === null) {
    return (
      <View style={{ flex: 1, backgroundColor: theme.color.background, alignItems: 'center', justifyContent: 'center', padding: 30, gap: 16 }}>
        <Text style={[theme.text.body, { textAlign: 'center', color: theme.color.inkSecondary }]}>
          Rien à afficher pour ce nutriment.
        </Text>
        <Button label="Fermer" variant="secondary" size="compact" onPress={() => router.back()} />
      </View>
    );
  }

  const nutrient = finding.key as NutrientKey;
  const scale = NUTRIENT_SCALE[nutrient];
  const beneficial = nutrient === 'fiber' || nutrient === 'protein';
  // Text colours: the bands keep the lighter fills.
  const colour =
    finding.tone === 'bad'
      ? theme.color.danger
      : finding.tone === 'watch'
        ? theme.color.accentText
        : theme.color.positiveText;
  const word = beneficial && finding.level !== 'low' ? (finding.level === 'high' ? 'Riche' : 'Source') : LEVEL_WORD[finding.level];
  const value = String(Math.round(finding.value * 10) / 10).replace('.', ',');
  const unit = nutrient === 'energy' ? 'cal' : 'g';

  // The scale runs to half again the upper mark, so a product past it still shows.
  const span = scale.high * 1.5;
  const position = Math.min(1, finding.value / span);
  const bands = [
    { share: scale.low / span, fill: beneficial ? theme.color.track : theme.color.positive, word: beneficial ? '' : 'Faible' },
    { share: (scale.high - scale.low) / span, fill: theme.color.accent, word: beneficial ? 'Source' : 'Moyen' },
    { share: 1 - scale.high / span, fill: beneficial ? theme.color.positive : theme.color.danger, word: beneficial ? 'Riche' : 'Élevé' },
  ];
  const marks = [scale.low, scale.high];

  return (
    <View style={{ flex: 1, backgroundColor: theme.color.background }}>
      <SheetHeader onClose={() => router.back()} />

      <ScrollView contentContainerStyle={{ paddingHorizontal: theme.space.screen, paddingBottom: insets.bottom + 24 }}>
        <View style={{ paddingHorizontal: theme.space.xs }}>
          <Text numberOfLines={1} style={[theme.text.caption, { color: theme.color.inkSecondary }]}>{product.name}</Text>
          <Text accessibilityRole="header" style={[theme.text.title, { color: theme.color.ink }]}>
            {NUTRIENT_LABEL[nutrient]}
          </Text>
        </View>

        <View
          accessible
          accessibilityLabel={`${value} ${unit === 'cal' ? 'calories' : 'grammes'} pour 100\u00a0g, ${word}. Repères à ${String(scale.low).replace('.', ',')} et ${String(scale.high).replace('.', ',')} ${scale.unit}.`}
          style={{ marginTop: theme.space.md, backgroundColor: theme.color.card, borderRadius: theme.radius.card, padding: theme.space.lg }}
        >
          <View style={{ flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12 }}>
            <View style={{ flexShrink: 1 }}>
              <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.6} style={[theme.text.figureLarge, { color: theme.color.ink }]}>{`${value} ${unit}`}</Text>
              <Text style={[theme.text.caption, { color: theme.color.inkSecondary }]}>pour 100&nbsp;g</Text>
            </View>
            <View style={{ backgroundColor: theme.color.surface, borderRadius: theme.radius.pill, paddingHorizontal: 11, paddingVertical: 5 }}>
              <Text style={[theme.text.meta, { color: colour }]}>{word}</Text>
            </View>
          </View>

          <View style={{ marginTop: 22, height: THUMB, justifyContent: 'center' }}>
            <View style={{ height: 8, borderRadius: 4, overflow: 'hidden', flexDirection: 'row' }}>
              {bands.map((band, index) => (
                <View key={index} style={{ width: `${band.share * 100}%`, backgroundColor: band.fill }} />
              ))}
            </View>
            <View
              style={{
                position: 'absolute',
                left: `${position * 100}%`,
                width: THUMB,
                height: THUMB,
                marginLeft: -THUMB / 2,
                borderRadius: THUMB / 2,
                backgroundColor: theme.color.card,
                borderWidth: 0.5,
                borderColor: theme.color.line,
                shadowColor: '#000000',
                shadowOpacity: 0.25,
                shadowRadius: 3,
                shadowOffset: { width: 0, height: 1 },
              }}
            />
          </View>

          <View style={{ height: 18, marginTop: 6 }}>
            {marks.map((mark) => (
              <Text
                key={mark}
                style={[theme.text.caption, { fontSize: 12, position: 'absolute', left: `${(mark / span) * 100}%`, transform: [{ translateX: '-50%' }], color: theme.color.inkSecondary }]}
              >
                {`${String(mark).replace('.', ',')}\u00a0${scale.unit.startsWith('%') ? '%' : scale.unit}`}
              </Text>
            ))}
          </View>
          <View style={{ flexDirection: 'row', marginTop: 2 }}>
            {bands.map((band, index) => (
              <Text key={index} style={[theme.text.caption, { fontSize: 12, width: `${band.share * 100}%`, textAlign: 'center', color: theme.color.inkSecondary }]}>
                {band.word}
              </Text>
            ))}
          </View>
        </View>

        <Text style={[theme.text.caption, { marginTop: 6, marginHorizontal: theme.space.lg, color: theme.color.inkSecondary }]}>
          Lu sur l&apos;étiquette du produit, via Open Food Facts.
        </Text>

        <Eyebrow style={{ marginTop: theme.space.xl, marginBottom: 6, marginHorizontal: theme.space.lg }}>Pourquoi ça compte</Eyebrow>
        <View style={{ backgroundColor: theme.color.card, borderRadius: theme.radius.card, padding: theme.space.lg }}>
          <Text style={[theme.text.body, { color: theme.color.ink }]}>{NUTRIENT_WHAT[nutrient]}</Text>
        </View>

        <View style={{ marginTop: theme.space.md, backgroundColor: theme.color.card, borderRadius: theme.radius.card, paddingHorizontal: theme.space.lg }}>
          <Tap
            dim={false}
            onPress={() => setExplained((was) => !was)}
            accessibilityState={{ expanded: explained }}
            style={{ minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 10 }}
          >
            <Text style={[theme.text.body, { flex: 1, color: theme.color.ink }]}>
              {beneficial ? 'Les seuils officiels' : 'Le barème'}
            </Text>
            <View style={{ transform: [{ rotate: explained ? '90deg' : '0deg' }] }}>
              <Icon name="chevron" size={14} weight="bold" color={theme.color.inkTertiary} />
            </View>
          </Tap>
          {explained && (
            <Text style={[theme.text.label, { ...theme.font.body, paddingBottom: 14, color: theme.color.inkSecondary }]}>
              {beneficial
                ? 'Seuils du règlement européen 1924/2006, ceux qui autorisent un emballage à écrire «\u00a0source de\u00a0» et «\u00a0riche en\u00a0».'
                : nutrient === 'energy'
                  ? "Ces deux repères sont les nôtres, pas ceux d'une autorité\u00a0: les calories ne figurent pas sur l'échelle officielle."
                  : "Seuils de l'échelle britannique FSA, celle des pastilles vertes, oranges et rouges sur les emballages."}
            </Text>
          )}
        </View>
      </ScrollView>
    </View>
  );
}
