import { Tap } from '@/components/Tap';
import { useEffect, useState, type ReactNode } from 'react';
import { ActivityIndicator, Alert, Linking, Platform, Pressable, ScrollView, Share, StyleSheet, Switch, Text, View } from 'react-native';
import Constants from 'expo-constants';
import * as FileSystem from 'expo-file-system/legacy';
import { router } from 'expo-router';
import { useTheme } from '@/theme/useTheme';
import { Button } from '@/components/Button';
import { CoachButton } from '@/components/CoachButton';
import { Icon, type IconName } from '@/components/Icon';
import { quotaLabel, useMeStore } from '@/store/me';
import { ForgetError, forgetEverything } from '@/api/forget';
import { apiFetch, apiText } from '@/api/client';
import { todayKey } from '@/store/day';
import { CONTACT_EMAIL, PRIVACY_URL, TERMS_URL } from '@/lib/links';
import { getPurchasesBridge } from '@/billing/purchases';
import { remindersBlocked, remindersOn, setReminders } from '@/notify/reminders';

const STORE = Platform.OS === 'android' ? 'Google Play' : 'App Store';
const VERSION = `Gloups ${Constants.expoConfig?.version ?? ''} (${
  Platform.OS === 'ios' ? (Constants.expoConfig?.ios?.buildNumber ?? '') : (Constants.expoConfig?.android?.versionCode ?? '')
})`;

type Tint = 'accent' | 'inkSecondary';

const ENTRIES: { href: '/settings/profile' | '/settings/kitchen' | '/settings/favorites' | '/settings/offline' | '/settings/health'; label: string; hint: string; icon: IconName; tint: Tint }[] = [
  { href: '/settings/profile', label: 'Ton profil', hint: 'Morphologie, activité, poids visé', icon: 'person', tint: 'accent' },
  { href: '/settings/kitchen', label: 'Ta cuisine', hint: 'À table, régime, allergies, appareils', icon: 'pan', tint: 'accent' },
  { href: '/settings/favorites', label: 'Tes favoris', hint: 'Tes repas et aliments habituels', icon: 'star', tint: 'accent' },
  { href: '/settings/offline', label: 'Scanner sans réseau', hint: 'Le catalogue français sur ton téléphone', icon: 'download', tint: 'inkSecondary' },
  { href: '/settings/health', label: 'Montre et balance', hint: 'Ce que Gloups lit et écrit dans Santé', icon: 'heart', tint: 'accent' },
];

/** Everything that is not the journal: the profile, the subscription, what Santé reads. */
export default function SettingsScreen() {
  const theme = useTheme();
  const tier = useMeStore((state) => state.tier);
  const analyses = useMeStore((state) => state.analyses);
  const [reminders, setOn] = useState(false);
  const [busy, setBusy] = useState<'export' | 'code' | 'restore' | null>(null);
  const [recoveryCode, setRecoveryCode] = useState<string | null>(null);

  useEffect(() => {
    void useMeStore.getState().load();
    void remindersOn().then(setOn);
  }, []);

  const toggleReminders = async (next: boolean) => {
    const on = await setReminders(next);
    setOn(on);
    if (next && !on && (await remindersBlocked())) {
      Alert.alert(
        'Notifications coupées',
        'Ton téléphone bloque les notifications de Gloups. Tu peux les rouvrir dans ses réglages.',
        [
          { text: 'Plus tard', style: 'cancel' },
          { text: 'Ouvrir les réglages', onPress: () => void Linking.openSettings() },
        ],
      );
    }
  };

  // A paid person manages the subscription where the store keeps it; the
  // paywall says where when the store gives no link.
  const subscription = async () => {
    if (tier !== 'paid') {
      router.push({ pathname: '/paywall', params: { reason: 'settings' } });
      return;
    }
    const url = (await getPurchasesBridge()?.managementUrl()) ?? null;
    if (url !== null) void Linking.openURL(url);
    else router.push({ pathname: '/paywall', params: { reason: 'settings' } });
  };

  const exportData = async () => {
    setBusy('export');
    try {
      const uri = `${FileSystem.cacheDirectory}gloups-${todayKey()}.json`;
      await FileSystem.writeAsStringAsync(uri, await apiText('/me/export'));
      await Share.share({ url: uri });
    } catch {
      Alert.alert('Export impossible', "Tes données n'ont pas pu être préparées. Réessaie dans un instant.");
    } finally {
      setBusy(null);
    }
  };

  const createCode = async () => {
    setBusy('code');
    try {
      setRecoveryCode((await apiFetch<{ code: string }>('/me/recovery-code', { method: 'POST' })).code);
    } catch {
      Alert.alert('Code impossible', "Le code n'a pas pu être créé. Réessaie dans un instant.");
    } finally {
      setBusy(null);
    }
  };

  const askCode = () =>
    Alert.alert(
      'Créer un code de récupération\u202f?',
      "Il permet de retrouver ton journal sur un nouveau téléphone. Un nouveau code remplace l'ancien.",
      [
        { text: 'Annuler', style: 'cancel' },
        { text: 'Créer', onPress: () => void createCode() },
      ],
    );

  const restore = async () => {
    const purchases = getPurchasesBridge();
    if (!purchases) {
      Alert.alert('Restaurer mes achats', "L'abonnement n'est pas encore disponible sur cette version.");
      return;
    }
    setBusy('restore');
    try {
      await purchases.restore();
      Alert.alert(
        'Restaurer mes achats',
        (await useMeStore.getState().waitForPaid()) ? 'Ton abonnement est de retour.' : `Aucun abonnement trouvé sur ton compte ${STORE}.`,
      );
    } catch {
      Alert.alert('Restaurer mes achats', `Impossible de joindre ${Platform.OS === 'android' ? 'Google Play' : "l'App Store"}. Réessaie dans un instant.`);
    } finally {
      setBusy(null);
    }
  };

  const forget = () => {
    Alert.alert(
      'Tout effacer\u202f?',
      'Ton profil, tes repas, tes photos et ton historique de poids. Rien ne peut être récupéré.',
      [
        { text: 'Annuler', style: 'cancel' },
        {
          text: 'Tout effacer',
          style: 'destructive',
          onPress: () =>
            void forgetEverything().catch((error: unknown) =>
              Alert.alert(
                'Effacement impossible',
                error instanceof ForgetError ? error.message : "L'effacement s'est arrêté en route. Réessaie dans un instant.",
              ),
            ),
        },
      ],
    );
  };

  const group = { marginTop: 20, backgroundColor: theme.color.card, borderRadius: theme.radius.card, borderCurve: 'continuous', overflow: 'hidden' } as const;
  const chevron = <Icon name="chevron" size={14} weight="bold" color={theme.color.inkTertiary} />;

  return (
    <ScrollView
      contentInsetAdjustmentBehavior="automatic"
      style={{ flex: 1, backgroundColor: theme.color.background }}
      contentContainerStyle={{ paddingHorizontal: theme.space.screen, paddingBottom: 32 }}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: theme.space.sm }}>
        <Text accessibilityRole="header" numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.6} style={[theme.text.title, { flex: 1, color: theme.color.ink }]}>
          Réglages
        </Text>
        <CoachButton />
      </View>

      {/* Two reminders, no more: the one that can still be acted on, and the one about a day nobody wrote down. */}
      <View style={[group, { marginTop: 12 }]}>
        <Row icon="bell" tint={theme.color.accent} label="Rappels">
          <Switch
            style={{ alignSelf: 'center' }}
            value={reminders}
            onValueChange={(next) => void toggleReminders(next)}
            accessibilityLabel="Rappels"
            accessibilityHint="17&nbsp;h&nbsp;40, ce qui manque pour le dîner prévu. 20&nbsp;h&nbsp;30, un mot si rien n'est noté."
            trackColor={{ true: theme.color.positive, false: theme.color.track }}
          />
        </Row>
        <Row label="Courses du dîner prévu" value={'17 h 40'} />
        <Row label="Si rien n'est noté" value={'20 h 30'} last />
      </View>

      <View style={group}>
        {ENTRIES.map((entry, index) => (
          <Row
            key={entry.href}
            icon={entry.icon}
            tint={theme.color[entry.tint]}
            label={entry.label}
            hint={entry.hint}
            last={index === ENTRIES.length - 1}
            onPress={() => router.push(entry.href)}
          >
            {chevron}
          </Row>
        ))}
      </View>

      <View style={group}>
        <Row
          icon="crown"
          tint={theme.color.accent}
          label={tier === 'paid' ? 'Gérer mon abonnement' : 'Ton abonnement'}
          detail={
            tier === 'paid'
              ? 'Analyses et coach sans limite'
              : (quotaLabel(analyses) ?? 'Gratuit, 3 analyses par jour')
          }
          last
          onPress={() => void subscription()}
        >
          <Icon name={tier === 'paid' ? 'external' : 'chevron'} size={14} weight="bold" color={theme.color.inkTertiary} />
        </Row>
      </View>

      <View style={group}>
        <Row
          icon="share"
          tint={theme.color.inkSecondary}
          label="Exporter mes données"
          hint="Tout ton journal, dans un fichier à garder"
          disabled={busy !== null}
          busy={busy === 'export'}
          onPress={() => void exportData()}
        >
          {busy === 'export' ? <ActivityIndicator color={theme.color.inkTertiary} /> : chevron}
        </Row>
        <Row
          icon="key"
          tint={theme.color.inkSecondary}
          label="Code de récupération"
          hint="Pour retrouver ton journal sur un nouveau téléphone"
          disabled={busy !== null}
          busy={busy === 'code'}
          last={recoveryCode === null}
          onPress={askCode}
        >
          {busy === 'code' ? <ActivityIndicator color={theme.color.inkTertiary} /> : chevron}
        </Row>
        {recoveryCode !== null && (
          <View style={{ paddingVertical: theme.space.md, paddingLeft: 58, paddingRight: theme.space.lg, gap: theme.space.sm }}>
            <Text selectable style={{ ...theme.font.rounded, fontSize: 24, letterSpacing: 1, color: theme.color.ink }}>
              {recoveryCode}
            </Text>
            <Text style={[theme.text.caption, { color: theme.color.inkSecondary }]}>
              Garde-le bien. Un nouveau code remplace l&apos;ancien.
            </Text>
            <Button label="Copier ou partager" variant="secondary" size="compact" onPress={() => void Share.share({ message: recoveryCode })} style={{ alignSelf: 'flex-start' }} />
          </View>
        )}
      </View>
      <Text style={[theme.text.caption, { marginTop: 6, paddingHorizontal: theme.space.lg, color: theme.color.inkSecondary }]}>
        Tes données sont stockées en France. Aucun compte, aucun email, rien de vendu.
      </Text>

      {/* The button that makes the line above credible. */}
      <Pressable
        onPress={forget}
        accessibilityRole="button"
        style={({ pressed }) => [group, { minHeight: 44, alignItems: 'center', justifyContent: 'center' }, pressed && { backgroundColor: theme.color.surface }]}
      >
        <Text style={[theme.text.body, { color: theme.color.danger }]}>Effacer toutes mes données</Text>
      </Pressable>

      <View style={{ marginTop: 20, alignItems: 'center' }}>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', columnGap: theme.space.lg }}>
          {[
            { label: 'Nous écrire', onPress: () => void Linking.openURL(`mailto:${CONTACT_EMAIL}`) },
            { label: 'Confidentialité', onPress: () => void Linking.openURL(PRIVACY_URL) },
            { label: 'Conditions', onPress: () => void Linking.openURL(TERMS_URL) },
            { label: busy === 'restore' ? 'Restauration...' : 'Restaurer mes achats', onPress: () => void restore() },
          ].map((link) => (
            <Tap key={link.label} onPress={link.onPress} accessibilityRole="link" style={{ minHeight: 44, justifyContent: 'center' }}>
              <Text style={[theme.text.caption, { color: theme.color.inkSecondary, textDecorationLine: 'underline' }]}>{link.label}</Text>
            </Tap>
          ))}
        </View>
        <Text style={[theme.text.caption, { color: theme.color.inkSecondary }]}>{VERSION}</Text>
      </View>
    </ScrollView>
  );
}

/**
 * One line of an iOS grouped list: a white symbol on a coloured square, the
 * label, then a value or a control. The hairline starts at the label.
 */
function Row({
  icon,
  tint,
  label,
  detail,
  hint,
  value,
  last = false,
  disabled = false,
  busy = false,
  onPress,
  children,
}: {
  icon?: IconName;
  tint?: string;
  label: string;
  /** A second line under the label. */
  detail?: string;
  /** What VoiceOver adds about where the row leads. */
  hint?: string;
  value?: string;
  last?: boolean;
  disabled?: boolean;
  busy?: boolean;
  onPress?: () => void;
  children?: ReactNode;
}) {
  const theme = useTheme();
  const content = (
    <>
      {icon === undefined || tint === undefined ? (
        <View style={{ width: 30 }} />
      ) : (
        <View style={{ width: 30, height: 30, borderRadius: 7, borderCurve: 'continuous', backgroundColor: tint, alignItems: 'center', justifyContent: 'center' }}>
          <Icon name={icon} size={17} weight="semibold" color={theme.color.onPrimary} fill={theme.color.onPrimary} />
        </View>
      )}
      <View
        style={{
          flex: 1,
          alignSelf: 'stretch',
          minHeight: detail === undefined ? 52 : 60,
          paddingVertical: detail === undefined ? 0 : 8,
          paddingRight: theme.space.lg,
          flexDirection: 'row',
          alignItems: 'center',
          gap: theme.space.sm,
          borderBottomWidth: last ? 0 : StyleSheet.hairlineWidth,
          borderBottomColor: theme.color.line,
        }}
      >
        <View style={{ flex: 1 }}>
          <Text style={[theme.text.body, { color: theme.color.ink }]}>{label}</Text>
          {detail !== undefined && <Text style={[theme.text.caption, { color: theme.color.inkSecondary }]}>{detail}</Text>}
        </View>
        {value !== undefined && <Text style={[theme.text.body, { color: theme.color.inkSecondary }]}>{value}</Text>}
        {children}
      </View>
    </>
  );
  const style = { flexDirection: 'row', alignItems: 'center', gap: theme.space.md, paddingLeft: theme.space.lg } as const;

  if (onPress === undefined) {
    return (
      <View accessible={children === undefined} style={style}>
        {content}
      </View>
    );
  }
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={detail === undefined ? label : `${label}, ${detail}`}
      accessibilityHint={hint}
      accessibilityState={{ disabled, busy }}
      style={({ pressed }) => [style, pressed && { backgroundColor: theme.color.surface }, disabled && !busy && { opacity: 0.4 }]}
    >
      {content}
    </Pressable>
  );
}
