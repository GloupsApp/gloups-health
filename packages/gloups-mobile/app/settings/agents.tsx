import { Icon } from '@/components/Icon';
import { SheetHeader } from '@/components/SheetHeader';
import { Tap } from '@/components/Tap';
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Alert, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { router } from 'expo-router';
import { useTheme } from '@/theme/useTheme';
import {
  MCP_URL,
  SCOPE_LABELS,
  type ConnectedAgent,
  connectedAgents,
  disconnectAgent,
  hostOf,
} from '@/api/agents';

const DAY_MONTH_YEAR = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' });

type Load = { state: 'loading' } | { state: 'failed' } | { state: 'ready'; agents: readonly ConnectedAgent[] };

export default function AgentsSettingsScreen() {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const [load, setLoad] = useState<Load>({ state: 'loading' });
  const [leaving, setLeaving] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      setLoad({ state: 'ready', agents: await connectedAgents() });
    } catch {
      setLoad({ state: 'failed' });
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const disconnect = (agent: ConnectedAgent) => {
    Alert.alert(`Déconnecter ${agent.name} ?`, 'Il perd tout de suite l’accès à ton Gloups.', [
      { text: 'Annuler', style: 'cancel' },
      {
        text: 'Déconnecter',
        style: 'destructive',
        onPress: async () => {
          setLeaving(agent.clientId);
          try {
            await disconnectAgent(agent.clientId);
          } catch {
            Alert.alert('Pas déconnecté', `${agent.name} n’a pas pu être déconnecté. Réessaie dans un instant.`);
          }
          setLeaving(null);
          await refresh();
        },
      },
    ]);
  };

  const group = { backgroundColor: theme.color.card, borderRadius: theme.radius.card, overflow: 'hidden' } as const;

  return (
    <View style={{ flex: 1, backgroundColor: theme.color.background }}>
      <SheetHeader done onClose={() => router.back()} />

      <ScrollView
        contentContainerStyle={{
          paddingHorizontal: theme.space.screen,
          paddingTop: theme.space.xs,
          paddingBottom: insets.bottom + 24,
          gap: theme.space.xl,
        }}
      >
        <View style={{ gap: theme.space.xs, paddingHorizontal: theme.space.xs }}>
          <Text accessibilityRole="header" style={[theme.text.title, { color: theme.color.ink }]}>
            Assistants connectés
          </Text>
          <Text style={[theme.text.body, { color: theme.color.inkSecondary }]}>
            Les assistants IA à qui tu as ouvert ton Gloups. Chacun ne voit que ce que tu as accepté, et
            jamais ton adresse e-mail.
          </Text>
        </View>

        {load.state === 'loading' && <ActivityIndicator color={theme.color.accent} />}

        {load.state === 'failed' && (
          <View style={{ gap: theme.space.sm }}>
            <Text accessibilityLiveRegion="polite" style={[theme.text.body, { color: theme.color.danger, paddingHorizontal: theme.space.xs }]}>
              La liste n’a pas pu être chargée.
            </Text>
            <Tap onPress={() => void refresh()} style={{ minHeight: 44, justifyContent: 'center', paddingHorizontal: theme.space.xs }}>
              <Text style={[theme.text.body, { color: theme.color.accentText }]}>Réessayer</Text>
            </Tap>
          </View>
        )}

        {load.state === 'ready' && load.agents.length === 0 && (
          <View style={[group, { padding: theme.space.lg, gap: theme.space.sm }]}>
            <Text style={[theme.text.bodyStrong, { color: theme.color.ink }]}>Aucun assistant pour l’instant</Text>
            <Text style={[theme.text.body, { color: theme.color.inkSecondary }]}>
              Dans ton assistant, ajoute un connecteur avec cette adresse. Il t’enverra te connecter et choisir ce
              qu’il peut faire.
            </Text>
            <Text selectable style={[theme.text.bodyStrong, { color: theme.color.accentText }]}>
              {MCP_URL}
            </Text>
          </View>
        )}

        {load.state === 'ready' && load.agents.length > 0 && (
          <View style={group}>
            {load.agents.map((agent, index) => {
              const host = hostOf(agent.uri);
              return (
                <View
                  key={agent.clientId}
                  style={{
                    flexDirection: 'row',
                    alignItems: 'flex-start',
                    gap: theme.space.md,
                    padding: theme.space.lg,
                    borderTopWidth: index === 0 ? 0 : StyleSheet.hairlineWidth,
                    borderTopColor: theme.color.line,
                  }}
                >
                  <View
                    style={{
                      width: 30,
                      height: 30,
                      borderRadius: 8,
                      backgroundColor: theme.color.surface,
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    <Icon name="sparkles" size={18} color={theme.color.inkOnSurface} />
                  </View>
                  <View style={{ flex: 1, gap: 4 }}>
                    <Text style={[theme.text.bodyStrong, { color: theme.color.ink }]}>{agent.name}</Text>
                    <Text style={[theme.text.caption, { color: theme.color.inkSecondary }]}>
                      {[host, `connecté le ${DAY_MONTH_YEAR.format(new Date(agent.connectedAt))}`]
                        .filter((part) => part !== null)
                        .join(' · ')}
                    </Text>
                    <Text style={[theme.text.caption, { color: theme.color.inkSecondary }]}>
                      {agent.scopes.map((scope) => SCOPE_LABELS[scope]).join(', ')}
                    </Text>
                    <Tap
                      onPress={() => disconnect(agent)}
                      disabled={leaving !== null}
                      accessibilityLabel={`Déconnecter ${agent.name}`}
                      style={{ minHeight: 44, justifyContent: 'center' }}
                    >
                      {leaving === agent.clientId ? (
                        <ActivityIndicator color={theme.color.danger} style={{ alignSelf: 'flex-start' }} />
                      ) : (
                        <Text style={[theme.text.body, { color: theme.color.danger }]}>Déconnecter</Text>
                      )}
                    </Tap>
                  </View>
                </View>
              );
            })}
          </View>
        )}

        <Text style={[theme.text.caption, { paddingHorizontal: theme.space.lg, color: theme.color.inkSecondary }]}>
          Ce que tu ouvres à un assistant part chez lui et chez le service d’IA qui le fait tourner, selon leurs
          propres conditions. Le déconnecter coupe son accès tout de suite.
        </Text>
      </ScrollView>
    </View>
  );
}
