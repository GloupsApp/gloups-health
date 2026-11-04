import { Tap } from '@/components/Tap';
import { memo, useEffect, useState } from 'react';
import { ActivityIndicator, Image, KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { router } from 'expo-router';
import { useTheme } from '@/theme/useTheme';
import { useSheetTop } from '@/lib/sheet';
import { useProductSearchStore } from '@/store/productSearch';
import type { Product } from '@/store/product';
import { SearchField } from '@/components/SearchField';
import { Eyebrow } from '@/components/Eyebrow';
import { Icon } from '@/components/Icon';
import { fetchManifest, offlineState } from '@/catalog/offline';
import { bandColor, productImage } from '@/lib/product';

/** Long enough not to search on the first letter, short enough for "riz". */
const MIN_LENGTH = 2;

const ProductRow = memo(function ProductRow({ product, last }: { product: Product; last: boolean }) {
  const theme = useTheme();
  const image = productImage(product);

  return (
    <Tap
      onPress={() => router.replace({ pathname: '/product', params: { barcode: product.barcode } })}
      accessibilityLabel={`Voir ${product.name}`}
      style={{ flexDirection: 'row', alignItems: 'center', gap: theme.space.md, paddingLeft: theme.space.lg }}
    >
      {/* The packaging first: it is how a product is recognised on a shelf. */}
      {image === null ? (
        <View style={{ width: 44, height: 44, borderRadius: 10, borderCurve: 'continuous', backgroundColor: theme.color.surface, alignItems: 'center', justifyContent: 'center' }}>
          <Icon name="package" size={20} weight="light" color={theme.color.inkTertiary} />
        </View>
      ) : (
        <Image source={{ uri: image }} resizeMode="contain" style={{ width: 44, height: 44, borderRadius: 10, backgroundColor: '#FFFFFF' }} />
      )}
      <View
        style={{
          flex: 1,
          minHeight: 64,
          flexDirection: 'row',
          alignItems: 'center',
          gap: theme.space.md,
          paddingVertical: 10,
          paddingRight: theme.space.lg,
          borderBottomWidth: last ? 0 : StyleSheet.hairlineWidth,
          borderBottomColor: theme.color.line,
        }}
      >
        <View style={{ flex: 1, gap: 1 }}>
          <Text numberOfLines={2} style={[theme.text.body, { color: theme.color.ink }]}>
            {product.name}
          </Text>
          <Text style={[theme.text.caption, { color: theme.color.inkSecondary }]}>
            {`${product.brand === null ? '' : `${product.brand} · `}${Math.round(product.kcalPer100)}\u00a0cal pour 100\u00a0g`}
          </Text>
        </View>
        {product.score !== null && (
          <View style={{ minWidth: 34, borderRadius: theme.radius.pill, paddingHorizontal: 8, paddingVertical: 3, alignItems: 'center', backgroundColor: bandColor(product.score.band, theme) }}>
            <Text style={{ ...theme.font.rounded, fontSize: 13, lineHeight: 18, color: theme.color.onBand }}>{product.score.value}</Text>
          </View>
        )}
      </View>
    </Tap>
  );
});

/**
 * A product by its name, for the times the barcode is unreachable: the jar is
 * at home, the packaging is gone, or the code will not read.
 */
export default function ProductsScreen() {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const sheetTop = useSheetTop();
  const products = useProductSearchStore((state) => state.products);
  const status = useProductSearchStore((state) => state.status);
  const search = useProductSearchStore((state) => state.search);
  const reset = useProductSearchStore((state) => state.reset);
  const [text, setText] = useState('');
  const [stale, setStale] = useState(false);

  // A catalogue downloaded before today has no pictures in it, and answers
  // before the server does: better to say so than to show grey squares.
  useEffect(() => {
    void Promise.all([offlineState(), fetchManifest()]).then(([local, manifest]) => {
      setStale(local.version !== null && manifest !== null && local.version !== manifest.version);
    });
  }, []);

  useEffect(() => {
    if (text.length < MIN_LENGTH) reset();
    else void search(text);
  }, [text, search, reset]);

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      style={{ flex: 1, backgroundColor: theme.color.background }}
    >
      <View style={{ paddingTop: sheetTop + theme.space.sm, paddingHorizontal: theme.space.screen, gap: theme.space.sm }}>
        <Text accessibilityRole="header" style={[theme.text.title, { color: theme.color.ink }]}>
          Produits
        </Text>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: theme.space.md }}>
          <View style={{ flex: 1 }}>
            <SearchField placeholder="nutella, skyr, pain de mie" onSearch={setText} autoFocus />
          </View>
          <Tap onPress={() => router.back()} accessibilityLabel="Fermer" style={{ minHeight: 44, justifyContent: 'center' }}>
            <Text style={[theme.text.body, { color: theme.color.accentText }]}>Annuler</Text>
          </Tap>
        </View>
      </View>

      <ScrollView contentContainerStyle={{ paddingHorizontal: theme.space.screen, paddingTop: theme.space.lg, paddingBottom: insets.bottom + 20, gap: 6 }} keyboardShouldPersistTaps="handled">
        {stale && (
          <Tap
            onPress={() => router.replace('/settings/offline')}
            accessibilityLabel="Mettre le catalogue à jour"
            style={{ flexDirection: 'row', alignItems: 'center', gap: theme.space.md, backgroundColor: theme.color.card, borderRadius: theme.radius.card, borderCurve: 'continuous', padding: theme.space.md, paddingLeft: theme.space.lg, marginBottom: theme.space.lg }}
          >
            <View style={{ width: 30, height: 30, borderRadius: 8, backgroundColor: theme.color.accent, alignItems: 'center', justifyContent: 'center' }}>
              <Icon name="package" size={17} color="#FFFFFF" />
            </View>
            <View style={{ flex: 1, gap: 1 }}>
              <Text style={[theme.text.label, { color: theme.color.ink }]}>Ton catalogue a vieilli</Text>
              <Text style={[theme.text.caption, { color: theme.color.inkSecondary }]}>
                Mets-le à jour pour les nouveautés des rayons.
              </Text>
            </View>
            <Icon name="chevron" size={13} weight="bold" color={theme.color.inkTertiary} />
          </Tap>
        )}

        {status === 'loading' && <ActivityIndicator color={theme.color.accent} style={{ marginTop: 20 }} />}

        {status === 'empty' && (
          <Text style={[theme.text.body, { paddingHorizontal: theme.space.lg, color: theme.color.inkSecondary }]}>
            Rien sous ce nom dans le catalogue français. Essaie la marque, ou scanne le code-barres.
          </Text>
        )}

        {status === 'error' && (
          <Text style={[theme.text.body, { paddingHorizontal: theme.space.lg, color: theme.color.inkSecondary }]}>
            La recherche n&apos;a pas répondu. Réessaie dans un instant.
          </Text>
        )}

        {products.length > 0 && (
          <>
            <Eyebrow style={{ paddingHorizontal: theme.space.lg }}>
              {`${products.length} résultat${products.length > 1 ? 's' : ''}`}
            </Eyebrow>
            <View style={{ backgroundColor: theme.color.card, borderRadius: theme.radius.card, borderCurve: 'continuous', overflow: 'hidden' }}>
              {products.map((product, index) => (
                <ProductRow key={product.barcode} product={product} last={index === products.length - 1} />
              ))}
            </View>
          </>
        )}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
