import { router } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  ActivityIndicator,
  Alert,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import {
  connectedAgents,
  disconnectAgent,
  hostOf,
  MCP_URL,
  scopeLabel,
} from "@/api/agents";
import type { ConnectedAgent } from "@/api/agents";
import { Icon } from "@/components/icon";
import { SheetHeader } from "@/components/sheet-header";
import { Tap } from "@/components/tap";
import { dateFormat } from "@/i18n/format";
import { useTheme } from "@/theme/use-theme";

const DAY_MONTH_YEAR = {
  day: "numeric",
  month: "long",
  year: "numeric",
} as const;

type Load =
  | { state: "loading" }
  | { state: "failed" }
  | { state: "ready"; agents: readonly ConnectedAgent[] };

const readAgents = async (): Promise<Load> => {
  try {
    return { agents: await connectedAgents(), state: "ready" };
  } catch {
    return { state: "failed" };
  }
};

const AgentsSettingsScreen = () => {
  const theme = useTheme();
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const [load, setLoad] = useState<Load>({ state: "loading" });
  const [leaving, setLeaving] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    setLoad(await readAgents());
  }, []);

  useEffect(() => {
    void readAgents().then(setLoad);
  }, []);

  const disconnect = (agent: ConnectedAgent) => {
    Alert.alert(
      t("account.agents.disconnectTitle", { name: agent.name }),
      t("account.agents.disconnectBody"),
      [
        { style: "cancel", text: t("common.cancel") },
        {
          onPress: async () => {
            setLeaving(agent.clientId);

            try {
              await disconnectAgent(agent.clientId);
            } catch {
              Alert.alert(
                t("account.agents.failedTitle"),
                t("account.agents.failedBody", { name: agent.name })
              );
            }

            setLeaving(null);
            await refresh();
          },
          style: "destructive",
          text: t("account.agents.disconnect"),
        },
      ]
    );
  };

  const group = {
    backgroundColor: theme.color.card,
    borderRadius: theme.radius.card,
    overflow: "hidden",
  } as const;

  return (
    <View style={{ backgroundColor: theme.color.background, flex: 1 }}>
      <SheetHeader done onClose={() => router.back()} />

      <ScrollView
        contentContainerStyle={{
          gap: theme.space.xl,
          paddingBottom: insets.bottom + 24,
          paddingHorizontal: theme.space.screen,
          paddingTop: theme.space.xs,
        }}
      >
        <View
          style={{ gap: theme.space.xs, paddingHorizontal: theme.space.xs }}
        >
          <Text
            accessibilityRole="header"
            style={[theme.text.title, { color: theme.color.ink }]}
          >
            {t("account.agents.title")}
          </Text>
          <Text style={[theme.text.body, { color: theme.color.inkSecondary }]}>
            {t("account.agents.intro")}
          </Text>
        </View>

        {load.state === "loading" && (
          <ActivityIndicator color={theme.color.accent} />
        )}

        {load.state === "failed" && (
          <View style={{ gap: theme.space.sm }}>
            <Text
              accessibilityLiveRegion="polite"
              style={[
                theme.text.body,
                {
                  color: theme.color.danger,
                  paddingHorizontal: theme.space.xs,
                },
              ]}
            >
              {t("account.agents.loadFailed")}
            </Text>
            <Tap
              onPress={() => {
                void refresh();
              }}
              style={{
                justifyContent: "center",
                minHeight: 44,
                paddingHorizontal: theme.space.xs,
              }}
            >
              <Text
                style={[theme.text.body, { color: theme.color.accentText }]}
              >
                {t("common.retry")}
              </Text>
            </Tap>
          </View>
        )}

        {load.state === "ready" && load.agents.length === 0 && (
          <View
            style={[group, { gap: theme.space.sm, padding: theme.space.lg }]}
          >
            <Text style={[theme.text.bodyStrong, { color: theme.color.ink }]}>
              {t("account.agents.emptyTitle")}
            </Text>
            <Text
              style={[theme.text.body, { color: theme.color.inkSecondary }]}
            >
              {t("account.agents.emptyBody")}
            </Text>
            <Text
              selectable
              style={[theme.text.bodyStrong, { color: theme.color.accentText }]}
            >
              {MCP_URL}
            </Text>
          </View>
        )}

        {load.state === "ready" && load.agents.length > 0 && (
          <View style={group}>
            {load.agents.map((agent, index) => {
              const host = hostOf(agent.uri);

              return (
                <View
                  key={agent.clientId}
                  style={{
                    alignItems: "flex-start",
                    borderTopColor: theme.color.line,
                    borderTopWidth: index === 0 ? 0 : StyleSheet.hairlineWidth,
                    flexDirection: "row",
                    gap: theme.space.md,
                    padding: theme.space.lg,
                  }}
                >
                  <View
                    style={{
                      alignItems: "center",
                      backgroundColor: theme.color.surface,
                      borderRadius: 8,
                      height: 30,
                      justifyContent: "center",
                      width: 30,
                    }}
                  >
                    <Icon
                      name="sparkles"
                      size={18}
                      color={theme.color.inkOnSurface}
                    />
                  </View>
                  <View style={{ flex: 1, gap: 4 }}>
                    <Text
                      style={[
                        theme.text.bodyStrong,
                        { color: theme.color.ink },
                      ]}
                    >
                      {agent.name}
                    </Text>
                    <Text
                      style={[
                        theme.text.caption,
                        { color: theme.color.inkSecondary },
                      ]}
                    >
                      {[
                        host,
                        t("account.agents.connectedOn", {
                          date: dateFormat(DAY_MONTH_YEAR).format(
                            new Date(agent.connectedAt)
                          ),
                        }),
                      ]
                        .filter((part) => part !== null)
                        .join(" · ")}
                    </Text>
                    <Text
                      style={[
                        theme.text.caption,
                        { color: theme.color.inkSecondary },
                      ]}
                    >
                      {agent.scopes.map(scopeLabel).join(", ")}
                    </Text>
                    <Tap
                      onPress={() => disconnect(agent)}
                      disabled={leaving !== null}
                      accessibilityLabel={t("account.agents.disconnectName", {
                        name: agent.name,
                      })}
                      style={{ justifyContent: "center", minHeight: 44 }}
                    >
                      {leaving === agent.clientId ? (
                        <ActivityIndicator
                          color={theme.color.danger}
                          style={{ alignSelf: "flex-start" }}
                        />
                      ) : (
                        <Text
                          style={[
                            theme.text.body,
                            { color: theme.color.danger },
                          ]}
                        >
                          {t("account.agents.disconnect")}
                        </Text>
                      )}
                    </Tap>
                  </View>
                </View>
              );
            })}
          </View>
        )}

        <Text
          style={[
            theme.text.caption,
            {
              color: theme.color.inkSecondary,
              paddingHorizontal: theme.space.lg,
            },
          ]}
        >
          {t("account.agents.footnote")}
        </Text>
      </ScrollView>
    </View>
  );
};

export default AgentsSettingsScreen;
