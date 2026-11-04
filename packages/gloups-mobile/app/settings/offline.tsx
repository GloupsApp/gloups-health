import { Tap } from '@/components/Tap';
import { Icon } from '@/components/Icon';
import { SheetHeader } from '@/components/SheetHeader';
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Alert, ScrollView, StyleSheet, Switch, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { router } from 'expo-router';
import { useTheme } from '@/theme/useTheme';
import {
  applyDelta,
  downloadCatalog,
  fetchManifest,
  offlineState,
  removeCatalog,
  type OfflineManifest,
  type OfflineState,
} from '@/catalog/offline';

const MEGABYTE = 1024 * 1024;

const DAY_MONTH = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'long' });

export default function OfflineSettingsScreen() {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const [state, setState] = useState<OfflineState | null>(null);
  const [manifest, setManifest] = useState<OfflineManifest | null>(null);
  const [downloading, setDownloading] = useState(false);
  const [progress, setProgress] = useState<number | null>(null);
  const [failed, setFailed] = useState(false);

  const refresh = useCallback(async () => {
    setState(await offlineState());
    setManifest(await fetchManifest());
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const download = async () => {
    if (manifest === null) return;

    setFailed(false);
    setDownloading(true);
    setProgress(0);
    // A phone holding the build before gets only what moved; anyone else
    // gets the whole file.
    let done = false;
    try {
      done = (await applyDelta(manifest)) || (await downloadCatalog(manifest, setProgress));
    } catch {
      done = false;
    }

    setDownloading(false);
    setProgress(null);
    if (!done) setFailed(true);
    await refresh();
  };

  const forget = () => {
    Alert.alert('Supprimer le catalogue\u202f?', 'Il faudra le retélécharger pour scanner hors ligne.', [
      { text: 'Annuler', style: 'cancel' },
      {
        text: 'Supprimer',
        style: 'destructive',
        onPress: () => void removeCatalog().then(refresh),
      },
    ]);
  };

  const installed = state !== null && state.version !== null;
  const stale = installed && manifest !== null && manifest.version !== state.version;
  const busy = downloading;

  return (
    <View style={{ flex: 1, backgroundColor: theme.color.background }}>
      <SheetHeader done onClose={() => router.back()} />

      <ScrollView contentContainerStyle={{ paddingHorizontal: theme.space.screen, paddingTop: theme.space.xs, paddingBottom: insets.bottom + 24, gap: theme.space.xl }}>
        <View style={{ gap: theme.space.xs, paddingHorizontal: theme.space.xs }}>
          <Text accessibilityRole="header" style={[theme.text.title, { color: theme.color.ink }]}>
            Scanner sans réseau
          </Text>
          <Text style={[theme.text.body, { color: theme.color.inkSecondary }]}>
            Le catalogue français tient sur ton téléphone. Une fois posé, un code-barres est lu
            instantanément, même au fond d&apos;un magasin sans réseau.
          </Text>
        </View>

        <View style={{ gap: 6 }}>
          <View style={{ backgroundColor: theme.color.card, borderRadius: theme.radius.card, overflow: 'hidden' }}>
            <View style={{ minHeight: 60, flexDirection: 'row', alignItems: 'center', gap: theme.space.md, paddingHorizontal: theme.space.lg, paddingVertical: 10 }}>
              <View style={{ width: 30, height: 30, borderRadius: 8, backgroundColor: theme.color.surface, alignItems: 'center', justifyContent: 'center' }}>
                <Icon name="barcode" size={18} color={theme.color.inkOnSurface} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={[theme.text.bodyStrong, { color: theme.color.ink }]}>Catalogue France</Text>
                <Text accessibilityLiveRegion="polite" style={[theme.text.caption, { color: theme.color.inkSecondary }]}>
                  {busy
                    ? progress === null
                      ? 'Téléchargement en cours'
                      : `Téléchargement ${Math.round(progress * 100)}\u00a0%`
                    : installed
                      ? `${state.products.toLocaleString('fr-FR')} produits, posé le ${DAY_MONTH.format(new Date(state.version ?? ''))}`
                      : manifest === null
                        ? 'Indisponible pour le moment'
                        : `${manifest.products.toLocaleString('fr-FR')} produits, ${Math.round(manifest.bytes / MEGABYTE)} Mo`}
                </Text>
              </View>
              <Switch
                value={installed || busy}
                disabled={busy || manifest === null}
                onValueChange={(next) => (next ? void download() : forget())}
                accessibilityLabel="Catalogue France sur le téléphone"
                trackColor={{ true: theme.color.primaryFill, false: theme.color.line }}
              />
            </View>

            {busy && (
              <View style={{ paddingHorizontal: theme.space.lg, paddingBottom: theme.space.lg }}>
                {/* A bar stuck at nought reads as a failure; a spinner reads as work. */}
                {progress === null ? (
                  <ActivityIndicator color={theme.color.accent} />
                ) : (
                  <View style={{ height: 6, borderRadius: theme.radius.pill, backgroundColor: theme.color.track, overflow: 'hidden' }}>
                    <View style={{ width: `${progress * 100}%`, height: '100%', backgroundColor: theme.color.primaryFill }} />
                  </View>
                )}
              </View>
            )}

            {stale && !busy && (
              <View style={{ paddingLeft: theme.space.lg }}>
                <Tap
                  onPress={() => void download()}
                  style={{ minHeight: 48, paddingRight: theme.space.lg, justifyContent: 'center', borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: theme.color.line }}
                >
                  <Text style={[theme.text.body, { color: theme.color.accentText }]}>
                    {`Mettre à jour · ${DAY_MONTH.format(new Date(manifest.version))}`}
                  </Text>
                </Tap>
              </View>
            )}
          </View>

          {failed && (
            <Text accessibilityLiveRegion="polite" style={[theme.text.caption, { paddingHorizontal: theme.space.lg, color: theme.color.danger }]}>
              Le téléchargement n&apos;a pas abouti. Rien n&apos;a été gardé à moitié.
            </Text>
          )}
          <Text style={[theme.text.caption, { paddingHorizontal: theme.space.lg, color: theme.color.inkSecondary }]}>
            À télécharger en wifi. Hors ligne, tu as les valeurs et la note.
          </Text>
        </View>
      </ScrollView>
    </View>
  );
}
