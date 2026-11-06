import { Tap } from '@/components/Tap';
import { memo, useEffect, useState } from 'react';
import { Image, StyleSheet, Text, View } from 'react-native';
import { router } from 'expo-router';
import Svg, { Circle } from 'react-native-svg';
import type { ProductScore } from '@gloups/contracts';
import { useTheme } from '@/theme/useTheme';
import type { Product } from '@/store/product';
import { fetchAlternatives, type Alternative } from '@/api/catalog';
import { bandColor, bandLabel, bandText } from '@/lib/product';
import { productRows, type Row } from '@/lib/nutrients';
import { Eyebrow } from '@/components/Eyebrow';
import { Icon } from '@/components/Icon';

/** The score on its ring, the arc as long as the mark. The scanner, the sheet and the session all draw it. */
export const ScoreRing = memo(function ScoreRing({
  score,
  size,
  stroke,
  fontSize,
}: {
  score: ProductScore | null;
  size: number;
  stroke: number;
  fontSize: number;
}) {
  const theme = useTheme();
  const centre = size / 2;
  const radius = (size - stroke) / 2;
  const circumference = 2 * Math.PI * radius;

  return (
    <View
      accessible
      accessibilityLabel={score === null ? 'Pas de note' : `Note ${score.value} sur 100, ${bandLabel(score.band)}`}
      style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}
    >
      <Svg width={size} height={size} style={{ position: 'absolute' }}>
        <Circle cx={centre} cy={centre} r={radius} fill="none" stroke={theme.color.track} strokeWidth={stroke} />
        {score !== null && score.value > 0 && (
          <Circle
            cx={centre}
            cy={centre}
            r={radius}
            fill="none"
            stroke={bandColor(score.band, theme)}
            strokeWidth={stroke}
            strokeLinecap="round"
            strokeDasharray={`${(circumference * score.value) / 100} ${circumference}`}
            transform={`rotate(-90 ${centre} ${centre})`}
          />
        )}
      </Svg>
      <Text maxFontSizeMultiplier={1} style={{ ...theme.font.rounded, fontSize, color: score === null ? theme.color.inkSecondary : theme.color.ink }}>
        {score?.value ?? '?'}
      </Text>
    </View>
  );
});

function FindingRow({ row, last }: { row: Row; last: boolean }) {
  const theme = useTheme();
  const ink =
    row.tone === 'bad' ? theme.color.danger : row.tone === 'watch' ? theme.color.accentText : theme.color.positiveText;
  const dot =
    row.tone === 'bad' ? theme.color.danger : row.tone === 'watch' ? theme.color.accent : theme.color.positive;

  return (
    <Tap
      disabled={row.nutrient === null}
      dim={false}
      onPress={() => router.push({ pathname: '/nutrient/[key]', params: { key: row.nutrient ?? '' } })}
      accessibilityLabel={row.nutrient === null ? undefined : `${row.title}, en savoir plus`}
      style={{ flexDirection: 'row', alignItems: 'center', gap: theme.space.md, paddingLeft: theme.space.lg }}
    >
      <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: dot }} />
      <View
        style={{
          flex: 1,
          minHeight: 52,
          flexDirection: 'row',
          alignItems: 'center',
          gap: theme.space.sm,
          paddingVertical: 10,
          paddingRight: theme.space.lg,
          borderBottomWidth: last ? 0 : StyleSheet.hairlineWidth,
          borderBottomColor: theme.color.line,
        }}
      >
        <View style={{ flex: 1, gap: 1 }}>
          <Text style={[theme.text.body, { color: theme.color.ink }]}>{row.title}</Text>
          <Text style={[theme.text.caption, { color: theme.color.inkSecondary }]}>{row.detail}</Text>
        </View>
        {/* Two hex digits of alpha: a pale wash of the tone behind its own ink. */}
        <View style={{ borderRadius: theme.radius.pill, paddingHorizontal: 9, paddingVertical: 3, backgroundColor: `${dot}26` }}>
          <Text style={[theme.text.meta, { color: ink }]}>{row.level}</Text>
        </View>
        {row.nutrient !== null && <Icon name="chevron" size={13} weight="bold" color={theme.color.inkTertiary} />}
      </View>
    </Tap>
  );
}

function Group({ rows, title }: { rows: Row[]; title: string }) {
  const theme = useTheme();
  if (rows.length === 0) return null;

  return (
    <View style={{ gap: 6 }}>
      <Eyebrow style={{ paddingHorizontal: theme.space.lg }}>{title}</Eyebrow>
      <View style={{ backgroundColor: theme.color.card, borderRadius: theme.radius.card, borderCurve: 'continuous', overflow: 'hidden' }}>
        {rows.map((row, index) => (
          <FindingRow key={row.key} row={row} last={index === rows.length - 1} />
        ))}
      </View>
    </View>
  );
}

function Alternatives({ barcode }: { barcode: string }) {
  const theme = useTheme();
  const [better, setBetter] = useState<Alternative[] | null>(null);

  useEffect(() => {
    let live = true;
    // Fetched after the sheet is on screen: the verdict must not wait on a search.
    void fetchAlternatives(barcode).then((found) => {
      if (live) setBetter(found);
    });
    return () => {
      live = false;
    };
  }, [barcode]);

  if (better === null || better.length === 0) return null;

  return (
    <View style={{ gap: 6 }}>
      <View style={{ flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', paddingHorizontal: theme.space.lg }}>
        <Eyebrow>À la place</Eyebrow>
        <Text style={[theme.text.caption, { color: theme.color.inkSecondary }]}>même rayon</Text>
      </View>
      <View style={{ backgroundColor: theme.color.card, borderRadius: theme.radius.card, borderCurve: 'continuous', overflow: 'hidden' }}>
        {better.map((candidate, index) => (
          <Tap
            key={candidate.barcode}
            onPress={() => router.replace({ pathname: '/product', params: { barcode: candidate.barcode } })}
            accessibilityLabel={`Voir ${candidate.name}`}
            style={{ flexDirection: 'row', alignItems: 'center', gap: theme.space.md, paddingLeft: theme.space.lg }}
          >
            {candidate.imageUrl === null ? (
              <View style={{ width: 40, height: 40, borderRadius: 10, backgroundColor: theme.color.surface }} />
            ) : (
              <Image source={{ uri: candidate.imageUrl }} resizeMode="contain" style={{ width: 40, height: 40, borderRadius: 10, backgroundColor: '#FFFFFF' }} />
            )}
            <View
              style={{
                flex: 1,
                minHeight: 60,
                flexDirection: 'row',
                alignItems: 'center',
                gap: theme.space.md,
                paddingVertical: 10,
                paddingRight: theme.space.lg,
                borderBottomWidth: index === better.length - 1 ? 0 : StyleSheet.hairlineWidth,
                borderBottomColor: theme.color.line,
              }}
            >
              <View style={{ flex: 1, gap: 1 }}>
                <Text style={[theme.text.body, { color: theme.color.ink }]}>{candidate.name}</Text>
                <Text style={[theme.text.caption, { color: theme.color.inkSecondary }]}>
                  {`${candidate.brand ?? 'Sans marque'} · ${Math.round(candidate.kcalPer100)}\u00a0cal / 100\u00a0g`}
                </Text>
              </View>
              <View style={{ minWidth: 30, borderRadius: theme.radius.pill, paddingHorizontal: 8, paddingVertical: 3, alignItems: 'center', backgroundColor: candidate.nutriscoreGrade <= 'b' ? theme.color.positive : theme.color.accent }}>
                <Text style={{ ...theme.font.rounded, fontSize: 13, lineHeight: 18, color: theme.color.onBand }}>
                  {candidate.nutriscoreGrade.toUpperCase()}
                </Text>
              </View>
            </View>
          </Tap>
        ))}
      </View>
    </View>
  );
}

/**
 * What Gloups makes of a packaged product: the mark, then every reason for it,
 * faults first. A row that stands on a nutrient opens the scale it was judged
 * against, because a level nobody can check is a level nobody should trust.
 */
export function ProductVerdict({ product }: { product: Product }) {
  const theme = useTheme();
  const rows = productRows(product);
  const against = rows.filter((row) => row.tone !== 'good');
  const inFavour = rows.filter((row) => row.tone === 'good');

  return (
    <View style={{ gap: 22 }}>
      {product.score === null ? (
        <View style={{ backgroundColor: theme.color.card, borderRadius: theme.radius.card, borderCurve: 'continuous', padding: theme.space.lg, gap: 4 }}>
          <Text style={[theme.text.bodyStrong, { color: theme.color.ink }]}>Pas de note pour ce produit</Text>
          <Text style={[theme.text.caption, { color: theme.color.inkSecondary }]}>
            Open Food Facts n&apos;a pas son Nutri-Score. Ce qui suit reste juste.
          </Text>
        </View>
      ) : (
        <View style={{ gap: theme.space.sm }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: theme.space.lg, backgroundColor: theme.color.card, borderRadius: theme.radius.card, borderCurve: 'continuous', padding: theme.space.lg }}>
            <ScoreRing score={product.score} size={68} stroke={7} fontSize={26} />
            <View style={{ flex: 1, gap: 2 }}>
              <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.6} style={[theme.text.heading, { color: bandText(product.score.band, theme) }]}>
                {bandLabel(product.score.band)}
              </Text>
              <Text style={[theme.text.caption, { color: theme.color.inkSecondary }]}>
                {`${against.length} point${against.length > 1 ? 's' : ''} négatif${against.length > 1 ? 's' : ''}, ${inFavour.length} positif${inFavour.length > 1 ? 's' : ''}`}
              </Text>
            </View>
          </View>

          {product.score.cappedBy != null && (
            <Text style={[theme.text.caption, { paddingHorizontal: theme.space.lg, color: theme.color.inkSecondary }]}>
              {`Note limitée à 49\u00a0: contient ${product.score.cappedBy.toUpperCase()}, un additif déconseillé par l'EFSA.`}
            </Text>
          )}
        </View>
      )}

      <Group rows={against} title="Négatifs" />
      <Group rows={inFavour} title="Positifs" />

      {product.ingredients !== null && (
        <View style={{ gap: 6 }}>
          <Eyebrow style={{ paddingHorizontal: theme.space.lg }}>Ingrédients</Eyebrow>
          <View style={{ backgroundColor: theme.color.card, borderRadius: theme.radius.card, borderCurve: 'continuous', padding: theme.space.lg }}>
            <Text style={[theme.text.caption, { color: theme.color.inkSecondary }]}>{product.ingredients}</Text>
          </View>
        </View>
      )}

      <Alternatives barcode={product.barcode} />
    </View>
  );
}
