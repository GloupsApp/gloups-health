import { Tap } from '@/components/Tap';
import { useEffect, useState } from 'react';
import { Linking, Platform, ScrollView, StyleSheet, Text, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { useTheme } from '@/theme/useTheme';
import { Button } from '@/components/Button';
import { BottomBar } from '@/components/BottomBar';
import { Icon } from '@/components/Icon';
import { SheetHeader } from '@/components/SheetHeader';
import { getPurchasesBridge } from '@/billing/purchases';
import { useMeStore } from '@/store/me';
import { PRIVACY_URL, TERMS_URL } from '@/lib/links';

const INCLUDED = ['Analyses photo illimitées', 'Demandes au coach illimitées'];

const STORE = Platform.OS === 'android' ? 'Google Play' : 'App Store';

type Reason = 'quota' | 'low' | 'settings' | 'coach';

/** What brought the person here, said first; the second line is for when nothing can be bought yet. */
const COPY: Record<Reason, { title: string; body: string; closed: string; stay: string }> = {
  quota: {
    title: 'Tes 3 analyses du jour sont utilisées',
    body: 'Elles reviennent demain matin. Abonné, tu photographies sans compter.',
    closed: "Elles reviennent demain matin. L'illimité arrive bientôt.",
    stay: 'Continuer avec 3 analyses par jour',
  },
  low: {
    title: "Plus qu'une analyse aujourd'hui",
    body: 'Abonné, tu photographies sans compter.',
    closed: "Tes 3 analyses reviennent demain matin. L'illimité arrive bientôt.",
    stay: 'Garder ma dernière analyse',
  },
  settings: {
    title: 'Gloups illimité',
    body: 'Gratuit, 3 analyses par jour. Abonné, tout est illimité.',
    closed: "Gratuit, 3 analyses par jour. L'illimité arrive bientôt.",
    stay: 'Rester en gratuit',
  },
  coach: {
    title: 'Ton coach, quand tu veux',
    body: 'Tes demandes reviennent lundi. Abonné, tu lui écris quand tu veux.',
    closed: "Tes demandes reviennent lundi. L'illimité arrive bientôt.",
    stay: 'Attendre lundi',
  },
};

export default function PaywallScreen() {
  const theme = useTheme();
  const { reason: asked } = useLocalSearchParams<{ reason?: string }>();
  const reason: Reason = asked === 'low' || asked === 'settings' || asked === 'coach' ? asked : 'quota';
  const copy = COPY[reason];
  const paid = useMeStore((state) => state.tier === 'paid');
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [price, setPrice] = useState<string | null>(null);
  const [manageUrl, setManageUrl] = useState<string | null>(null);

  const purchases = getPurchasesBridge();

  useEffect(() => {
    if (purchases === null) return;
    // The store's own figure, in the person's currency; nothing is shown until it says.
    void purchases.monthlyPrice().then(setPrice);
    void purchases.managementUrl().then(setManageUrl);
  }, [purchases]);

  const restore = async () => {
    if (!purchases) {
      setNote("L'abonnement n'est pas encore disponible sur cette version.");
      return;
    }

    setBusy(true);
    try {
      await purchases.restore();
      setNote(
        (await useMeStore.getState().waitForPaid())
          ? 'Ton abonnement est de retour.'
          : `Aucun abonnement trouvé sur ton compte ${STORE}.`,
      );
    } catch {
      setNote(`Impossible de joindre ${Platform.OS === 'android' ? 'Google Play' : "l'App Store"}. Réessaie dans un instant.`);
    } finally {
      setBusy(false);
    }
  };

  const buy = async () => {
    if (!purchases) {
      setNote("L'abonnement n'est pas encore disponible sur cette version.");
      return;
    }

    setBusy(true);
    try {
      const outcome = await purchases.purchaseMonthly();
      if (outcome.status === 'purchased') {
        if (await useMeStore.getState().waitForPaid()) {
          router.back();
          return;
        }
        setNote("L'achat est passé. Il met un moment à arriver jusqu'à Gloups\u00a0: rouvre cet écran dans une minute.");
        return;
      }
      if (outcome.status === 'cancelled') return;
      setNote(
        outcome.status === 'unavailable'
          ? "L'offre n'est pas disponible pour le moment."
          : "L'achat n'a pas abouti. Rien ne t'a été facturé.",
      );
    } finally {
      setBusy(false);
    }
  };

  const link = (label: string, onPress: () => void) => (
    <Tap onPress={onPress} accessibilityRole="link" style={{ minHeight: 44, justifyContent: 'center' }}>
      <Text style={{ ...theme.font.body, fontSize: 12, lineHeight: 16, color: theme.color.inkSecondary, textDecorationLine: 'underline' }}>{label}</Text>
    </Tap>
  );

  const group = { backgroundColor: theme.color.card, borderRadius: theme.radius.card, overflow: 'hidden' } as const;
  const separator = { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: theme.color.line };

  if (paid) {
    return (
      <View style={{ flex: 1, backgroundColor: theme.color.background }}>
        <SheetHeader onClose={() => router.back()} />
        <ScrollView contentContainerStyle={{ paddingHorizontal: theme.space.screen, paddingTop: theme.space.sm, gap: theme.space.md }}>
          <Text accessibilityRole="header" style={[theme.text.title, { textAlign: 'center', color: theme.color.ink }]}>
            {'Gloups illimité\nest à toi'}
          </Text>
          <Text style={[theme.text.body, { textAlign: 'center', color: theme.color.inkSecondary }]}>
            {`Analyses et coach sans limite. L'abonnement se gère dans ton compte ${STORE}.`}
          </Text>
        </ScrollView>
        {manageUrl !== null && (
          <BottomBar>
            <Button label="Gérer mon abonnement" icon="external" onPress={() => void Linking.openURL(manageUrl)} />
          </BottomBar>
        )}
      </View>
    );
  }

  return (
    <View style={{ flex: 1, backgroundColor: theme.color.background }}>
      <SheetHeader onClose={() => router.back()} />

      <ScrollView contentContainerStyle={{ paddingHorizontal: theme.space.screen, paddingTop: theme.space.xs, paddingBottom: theme.space.xl }}>
        <View style={{ gap: theme.space.sm, paddingHorizontal: theme.space.sm }}>
          <Text accessibilityRole="header" style={[theme.text.heading, { textAlign: 'center', color: theme.color.ink }]}>
            {copy.title}
          </Text>
          <Text style={[theme.text.body, { textAlign: 'center', color: theme.color.inkSecondary }]}>
            {purchases === null ? copy.closed : copy.body}
          </Text>
        </View>

        <View style={[group, { marginTop: theme.space.xl }]}>
          <View style={{ minHeight: 52, flexDirection: 'row', alignItems: 'center', gap: theme.space.md, paddingHorizontal: theme.space.lg }}>
            <Text style={[theme.text.bodyStrong, { flex: 1, color: theme.color.ink }]}>Gloups illimité</Text>
            {/* No price where there is nothing to buy: a button that cannot
                charge anyone must not name a sum. */}
            {purchases === null ? (
              <Text style={[theme.text.body, { color: theme.color.accentText }]}>Bientôt</Text>
            ) : (
              price !== null && <Text style={[theme.text.body, { color: theme.color.inkSecondary }]}>{`${price} / mois`}</Text>
            )}
          </View>
          {INCLUDED.map((line) => (
            <View key={line} style={{ paddingLeft: theme.space.lg }}>
              <View style={[separator, { minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: theme.space.md, paddingRight: theme.space.lg }]}>
                <Icon name="check" size={17} weight="bold" color={theme.color.accentText} />
                <Text style={[theme.text.body, { flex: 1, color: theme.color.ink }]}>{line}</Text>
              </View>
            </View>
          ))}
        </View>

        <Text style={[theme.text.caption, { marginTop: theme.space.md, paddingHorizontal: theme.space.lg, color: theme.color.inkSecondary }]}>
          Toujours gratuit&nbsp;: 3 analyses par jour, le scan, la saisie et tes courbes.
        </Text>
      </ScrollView>

      <BottomBar style={{ gap: theme.space.xs }}>
        {note !== null && (
          <Text accessibilityLiveRegion="polite" style={[theme.text.caption, { textAlign: 'center', color: theme.color.inkOnSurface }]}>
            {note}
          </Text>
        )}
        <Button
          label={purchases === null ? 'Continuer' : "S'abonner"}
          loading={busy}
          onPress={() => (purchases === null ? router.back() : void buy())}
        />
        {purchases !== null && <Button label={copy.stay} variant="ghost" onPress={() => router.back()} style={{ minHeight: 44 }} />}

        {/* Required by App Review next to a subscription: what renews, how to stop it, the terms. */}
        {purchases !== null && (
          <>
            <Text style={{ ...theme.font.body, fontSize: 11, lineHeight: 14, textAlign: 'center', color: theme.color.inkSecondary }}>
              {`Abonnement mensuel${price === null ? '' : ` à ${price}`}, renouvelé automatiquement chaque mois tant que tu ne le résilies pas. Le paiement est débité sur ton compte ${STORE} à la confirmation de l'achat. Pour résilier, va dans les réglages de ce compte au moins 24 heures avant la fin du mois en cours.`}
            </Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', columnGap: theme.space.md }}>
              {link('Conditions', () => void Linking.openURL(TERMS_URL))}
              {link('Confidentialité', () => void Linking.openURL(PRIVACY_URL))}
              {link('Restaurer mes achats', () => void restore())}
            </View>
          </>
        )}
      </BottomBar>
    </View>
  );
}
