import { Tap } from '@/components/Tap';
import { memo, useMemo } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useSheetTop } from '@/lib/sheet';
import { router } from 'expo-router';
import { useTheme } from '@/theme/useTheme';
import { byScore, useScanSessionStore, type ScannedProduct } from '@/store/scanSession';
import { bandColor, bandLabel } from '@/lib/product';
import { Button } from '@/components/Button';
import { Eyebrow } from '@/components/Eyebrow';
import { ScoreRing } from '@/components/ProductVerdict';

const RankRow = memo(function RankRow({ product, rank, last }: { product: ScannedProduct; rank: number; last: boolean }) {
  const theme = useTheme();

  return (
    <Tap
      onPress={() => router.push({ pathname: '/product', params: { barcode: product.barcode } })}
      accessibilityLabel={`Voir ${product.name}`}
      style={{ flexDirection: 'row', alignItems: 'center', gap: theme.space.md, paddingLeft: theme.space.lg }}
    >
      <Text style={[theme.text.meta, { minWidth: 16, color: theme.color.inkSecondary }]}>{rank}</Text>
      <View
        style={{
          flex: 1,
          minHeight: 56,
          flexDirection: 'row',
          alignItems: 'center',
          gap: theme.space.md,
          paddingVertical: theme.space.sm,
          paddingRight: theme.space.lg,
          borderBottomWidth: last ? 0 : StyleSheet.hairlineWidth,
          borderBottomColor: theme.color.line,
        }}
      >
        <View style={{ flex: 1, gap: 1 }}>
          <Text numberOfLines={2} style={[theme.text.body, { color: theme.color.ink }]}>{product.name}</Text>
          <Text numberOfLines={1} style={[theme.text.caption, { color: theme.color.inkSecondary }]}>
            {`${product.brand ?? 'Sans marque'} · ${Math.round(product.kcalPer100)}\u00a0cal / 100\u00a0g`}
          </Text>
        </View>
        <View
          style={{
            minWidth: 34,
            borderRadius: theme.radius.pill,
            paddingHorizontal: 8,
            paddingVertical: 3,
            alignItems: 'center',
            backgroundColor: product.score === null ? theme.color.surface : bandColor(product.score.band, theme),
          }}
        >
          <Text style={{ ...theme.font.rounded, fontSize: 13, lineHeight: 18, color: product.score === null ? theme.color.inkSecondary : theme.color.onBand }}>
            {product.score?.value ?? '?'}
          </Text>
        </View>
      </View>
    </Tap>
  );
});

/**
 * The products of a scanning session, best first. This is where two jars off
 * the same shelf get settled.
 */
export default function SessionScreen() {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const sheetTop = useSheetTop();
  const products = useScanSessionStore((state) => state.products);
  const clear = useScanSessionStore((state) => state.clear);
  const sorted = useMemo(() => byScore(products), [products]);
  const best = sorted[0];

  return (
    <View style={{ flex: 1, backgroundColor: theme.color.background }}>
      <View style={{ paddingTop: sheetTop + theme.space.xs, paddingHorizontal: theme.space.screen + theme.space.xs, flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', gap: theme.space.md }}>
        <View style={{ flex: 1 }}>
          <Text style={[theme.text.caption, { color: theme.color.inkSecondary }]}>Session en cours</Text>
          <Text accessibilityRole="header" style={[theme.text.title, { color: theme.color.ink }]}>
            {products.length === 1 ? 'Un produit' : `${products.length} produits`}
          </Text>
        </View>
        <Tap
          accessibilityLabel="Vider la session"
          onPress={() => {
            clear();
            router.back();
          }}
          style={{ minHeight: 44, justifyContent: 'center', marginBottom: theme.space.xs }}
        >
          <Text style={[theme.text.body, { color: theme.color.accentText }]}>Vider</Text>
        </Tap>
      </View>

      <ScrollView contentContainerStyle={{ paddingHorizontal: theme.space.screen, paddingTop: theme.space.lg, paddingBottom: theme.space.lg, gap: 6 }}>
        {best !== undefined && best.score !== null && (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: theme.space.md, backgroundColor: theme.color.card, borderRadius: theme.radius.card, borderCurve: 'continuous', padding: theme.space.lg, marginBottom: theme.space.lg }}>
            <ScoreRing score={best.score} size={56} stroke={7} fontSize={18} />
            <Text style={[theme.text.caption, { flex: 1, color: theme.color.inkSecondary }]}>
              {'Le meilleur du lot est '}
              <Text style={{ ...theme.font.bodyHeavy, color: theme.color.ink }}>{best.name}</Text>
              {`, ${bandLabel(best.score.band).toLowerCase()} à ${best.score.value} sur 100.`}
            </Text>
          </View>
        )}

        {sorted.length > 0 && (
          <>
            <Eyebrow style={{ paddingHorizontal: theme.space.lg }}>Classement</Eyebrow>
            <View style={{ backgroundColor: theme.color.card, borderRadius: theme.radius.card, borderCurve: 'continuous', overflow: 'hidden' }}>
              {sorted.map((product, index) => (
                <RankRow key={product.barcode} product={product} rank={index + 1} last={index === sorted.length - 1} />
              ))}
            </View>
          </>
        )}
      </ScrollView>

      <View style={{ paddingHorizontal: theme.space.screen, paddingBottom: insets.bottom + 14, flexDirection: 'row', gap: theme.space.sm }}>
        <Button
          label="Scanner encore"
          onPress={() => {
            router.back();
            router.navigate('/scanner');
          }}
          style={{ flex: 1 }}
        />
        <Button label="Fermer" variant="secondary" onPress={() => router.back()} />
      </View>
    </View>
  );
}
