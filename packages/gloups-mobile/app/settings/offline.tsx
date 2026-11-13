import { router } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  ActivityIndicator,
  Alert,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import {
  applyDelta,
  downloadCatalog,
  fetchManifest,
  OFFLINE_COUNTRIES,
  offlineState,
  removeCatalog,
  suggestedCountry,
} from "@/catalog/offline";
import type {
  OfflineCountry,
  OfflineManifest,
  OfflineState,
} from "@/catalog/offline";
import { Icon } from "@/components/icon";
import { Segmented } from "@/components/segmented";
import { SheetHeader } from "@/components/sheet-header";
import { Tap } from "@/components/tap";
import { dateFormat, formatNumber } from "@/i18n/format";
import { useTheme } from "@/theme/use-theme";

const MEGABYTE = 1024 * 1024;

const DAY_MONTH = { day: "numeric", month: "long" } as const;

const OfflineSettingsScreen = () => {
  const theme = useTheme();
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const [state, setState] = useState<OfflineState | null>(null);

  /** The country on show: the one held, else the one picked, else the phone's own. */
  const [country, setCountry] = useState<OfflineCountry>(() =>
    suggestedCountry()
  );

  const [manifest, setManifest] = useState<OfflineManifest | null>(null);
  const [downloading, setDownloading] = useState(false);
  const [progress, setProgress] = useState<number | null>(null);
  const [failed, setFailed] = useState(false);

  const countryName = (one: OfflineCountry) =>
    t(`account.offline.countries.${one}`);

  const showHeld = useCallback(
    async (held: OfflineState, picked?: OfflineCountry) => {
      const shown = held.country ?? picked ?? suggestedCountry();
      setState(held);
      setCountry(shown);
      setManifest(await fetchManifest(shown));
    },
    []
  );

  const refresh = useCallback(
    (picked?: OfflineCountry) =>
      offlineState().then((held) => showHeld(held, picked)),
    [showHeld]
  );

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const download = async (target: OfflineManifest | null = manifest) => {
    if (target === null) {
      return;
    }

    setFailed(false);
    setDownloading(true);
    setProgress(0);
    // A phone holding the build before gets only what moved; anyone else
    // gets the whole file.
    let done = false;

    try {
      done =
        (await applyDelta(target)) ||
        (await downloadCatalog(target, setProgress));
    } catch {
      done = false;
    }

    setDownloading(false);
    setProgress(null);

    if (!done) {
      setFailed(true);
    }

    await refresh();
  };

  /**
   * With nothing held, picking only changes what the switch downloads. With a
   * catalogue held, the other country replaces it, so the size is asked about first.
   */
  const choose = async (next: OfflineCountry) => {
    if (next === country) {
      return;
    }

    if (state === null || state.country === null) {
      setCountry(next);
      setManifest(null);
      await refresh(next);

      return;
    }

    const held = state.country;
    const other = await fetchManifest(next);

    if (other === null) {
      Alert.alert(
        t("account.offline.countryUnavailable", { country: countryName(next) })
      );

      return;
    }

    Alert.alert(
      t("account.offline.switchTitle", { country: countryName(next) }),
      t("account.offline.switchBody", {
        country: countryName(held),
        megabytes: Math.round(other.bytes / MEGABYTE),
      }),
      [
        { style: "cancel", text: t("common.cancel") },
        {
          onPress: () => {
            setCountry(next);
            setManifest(other);
            void download(other);
          },
          text: t("account.offline.switchConfirm"),
        },
      ]
    );
  };

  const forget = () => {
    Alert.alert(
      t("account.offline.removeTitle"),
      t("account.offline.removeBody"),
      [
        { style: "cancel", text: t("common.cancel") },
        {
          onPress: () => {
            void removeCatalog().then(() => refresh(country));
          },
          style: "destructive",
          text: t("common.delete"),
        },
      ]
    );
  };

  const installed = state !== null && state.version !== null;

  const stale =
    installed && manifest !== null && manifest.version !== state.version;

  const busy = downloading;

  /** Where the catalogue stands: on its way, on the phone, or ready to fetch. */
  const statusLine = () => {
    if (busy) {
      return progress === null
        ? t("account.offline.downloading")
        : t("account.offline.downloadingPercent", {
            percent: Math.round(progress * 100),
          });
    }

    if (installed) {
      return t("account.offline.installed", {
        date: dateFormat(DAY_MONTH).format(new Date(state.version ?? "")),
        products: formatNumber(state.products),
      });
    }

    return manifest === null
      ? t("account.offline.unavailable")
      : t("account.offline.available", {
          megabytes: Math.round(manifest.bytes / MEGABYTE),
          products: formatNumber(manifest.products),
        });
  };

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
            {t("account.offline.title")}
          </Text>
          <Text style={[theme.text.body, { color: theme.color.inkSecondary }]}>
            {t("account.offline.intro")}
          </Text>
        </View>

        <View style={{ gap: 6 }}>
          <View
            style={{
              backgroundColor: theme.color.card,
              borderRadius: theme.radius.card,
              overflow: "hidden",
            }}
          >
            <View
              style={{
                alignItems: "center",
                flexDirection: "row",
                gap: theme.space.md,
                minHeight: 60,
                paddingHorizontal: theme.space.lg,
                paddingVertical: 10,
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
                  name="barcode"
                  size={18}
                  color={theme.color.inkOnSurface}
                />
              </View>
              <View style={{ flex: 1 }}>
                <Text
                  style={[theme.text.bodyStrong, { color: theme.color.ink }]}
                >
                  {t("account.offline.catalog", {
                    country: countryName(country),
                  })}
                </Text>
                <Text
                  accessibilityLiveRegion="polite"
                  style={[
                    theme.text.caption,
                    { color: theme.color.inkSecondary },
                  ]}
                >
                  {statusLine()}
                </Text>
              </View>
              <Switch
                value={installed || busy}
                disabled={busy || manifest === null}
                onValueChange={(next) => {
                  if (next) {
                    void download();
                  } else {
                    forget();
                  }
                }}
                accessibilityLabel={t("account.offline.switchLabel", {
                  country: countryName(country),
                })}
                trackColor={{
                  false: theme.color.line,
                  true: theme.color.primaryFill,
                }}
              />
            </View>

            {busy && (
              <View
                style={{
                  paddingBottom: theme.space.lg,
                  paddingHorizontal: theme.space.lg,
                }}
              >
                {/* A bar stuck at nought reads as a failure; a spinner reads as work. */}
                {progress === null ? (
                  <ActivityIndicator color={theme.color.accent} />
                ) : (
                  <View
                    style={{
                      backgroundColor: theme.color.track,
                      borderRadius: theme.radius.pill,
                      height: 6,
                      overflow: "hidden",
                    }}
                  >
                    <View
                      style={{
                        backgroundColor: theme.color.primaryFill,
                        height: "100%",
                        width: `${progress * 100}%`,
                      }}
                    />
                  </View>
                )}
              </View>
            )}

            {stale && !busy && (
              <View style={{ paddingLeft: theme.space.lg }}>
                <Tap
                  onPress={() => {
                    void download();
                  }}
                  style={{
                    borderTopColor: theme.color.line,
                    borderTopWidth: StyleSheet.hairlineWidth,
                    justifyContent: "center",
                    minHeight: 48,
                    paddingRight: theme.space.lg,
                  }}
                >
                  <Text
                    style={[theme.text.body, { color: theme.color.accentText }]}
                  >
                    {t("account.offline.update", {
                      date: dateFormat(DAY_MONTH).format(
                        new Date(manifest.version)
                      ),
                    })}
                  </Text>
                </Tap>
              </View>
            )}
          </View>

          {failed && (
            <Text
              accessibilityLiveRegion="polite"
              style={[
                theme.text.caption,
                {
                  color: theme.color.danger,
                  paddingHorizontal: theme.space.lg,
                },
              ]}
            >
              {t("account.offline.failed")}
            </Text>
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
            {t("account.offline.wifi")}
          </Text>
        </View>

        <View style={{ gap: 6 }}>
          <Text
            accessibilityRole="header"
            style={[
              theme.text.label,
              {
                color: theme.color.inkSecondary,
                paddingHorizontal: theme.space.lg,
              },
            ]}
          >
            {t("account.offline.countryTitle")}
          </Text>
          <Segmented
            options={OFFLINE_COUNTRIES.map((one) => ({
              label: countryName(one),
              value: one,
            }))}
            value={country}
            disabled={busy}
            onChange={(next) => {
              const picked = OFFLINE_COUNTRIES.find((one) => one === next);

              if (picked !== undefined) {
                void choose(picked);
              }
            }}
          />
          <Text
            style={[
              theme.text.caption,
              {
                color: theme.color.inkSecondary,
                paddingHorizontal: theme.space.lg,
              },
            ]}
          >
            {t("account.offline.countryHint")}
          </Text>
        </View>
      </ScrollView>
    </View>
  );
};

export default OfflineSettingsScreen;
