import { CameraView, useCameraPermissions } from "expo-camera";
import * as Haptics from "expo-haptics";
import { router, useIsFocused, useLocalSearchParams } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  Image,
  KeyboardAvoidingView,
  Linking,
  Platform,
  Text,
  TextInput,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Button } from "@/components/Button";
import { Glass } from "@/components/Glass";
import { Icon } from "@/components/Icon";
import { ScoreRing } from "@/components/ProductVerdict";
import { Tap } from "@/components/Tap";
import { bandColor } from "@/lib/product";
import { matchingItem } from "@/lib/shopping-match";
import { useScanSessionStore } from "@/store/scanSession";
import { useShoppingStore } from "@/store/shopping";
import { useTheme } from "@/theme/useTheme";

const CODE_LENGTH = { min: 8, max: 14 };

/**
 * Barcodes only, reached from the camera. Reading labels in a shop is a
 * different errand from logging a meal, but not one that earns a permanent
 * seat: this camera simply has no shutter to press by mistake.
 */
export default function ScannerScreen() {
  const theme = useTheme();
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const [permission, requestPermission] = useCameraPermissions();
  const focused = useIsFocused();
  const [typing, setTyping] = useState(false);
  const [typed, setTyped] = useState("");
  const [note, setNote] = useState<string | null>(null);
  const products = useScanSessionStore((state) => state.products);
  const pending = useScanSessionStore((state) => state.pending);
  const scan = useScanSessionStore((state) => state.scan);
  // In a shop the errand is the list, not the journal: same camera, other verdict.
  const shopping = useLocalSearchParams<{ mode?: string }>().mode === "shop";
  const items = useShoppingStore((state) => state.items);
  const loadShopping = useShoppingStore((state) => state.load);
  const check = useShoppingStore((state) => state.check);
  const add = useShoppingStore((state) => state.add);
  const noteTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(
    () => () => {
      if (noteTimer.current !== null) clearTimeout(noteTimer.current);
    },
    []
  );

  useEffect(() => {
    if (shopping) void loadShopping();
  }, [shopping, loadShopping]);

  const say = (message: string) => {
    setNote(message);
    if (noteTimer.current !== null) clearTimeout(noteTimer.current);
    noteTimer.current = setTimeout(() => setNote(null), 2500);
  };

  /**
   * Reading never navigates: the frame keeps scanning and the product drops
   * into the pile, which is the only way to walk an aisle with this open.
   */
  const take = async (barcode: string) => {
    const outcome = await scan(barcode);
    if (outcome === "repeat") return;

    if (outcome === "added") {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      return;
    }

    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
    say(
      outcome === "unknown"
        ? t("logging.scanner.unknown")
        : t("logging.scanner.failed")
    );
  };

  // A full-screen modal cannot be replaced by a sheet: it closes, then the fiche opens.
  const open = (barcode: string) => {
    router.back();
    router.push({ pathname: "/product", params: { barcode } });
  };

  const last = products[0];
  const onList = last === undefined ? null : matchingItem(last.name, items);
  const left = items.filter((item) => !item.checked).length;

  if (permission !== null && !permission.granted) {
    return (
      <View
        style={{
          flex: 1,
          backgroundColor: theme.color.background,
          paddingHorizontal: theme.space.screen,
          paddingTop: insets.top + 72,
          gap: theme.space.md,
        }}
      >
        <View
          style={{
            position: "absolute",
            top: insets.top + theme.space.sm,
            left: theme.space.lg,
          }}
        >
          <Tap
            onPress={() => router.back()}
            accessibilityLabel={t("common.close")}
          >
            <Glass
              interactive
              fallback={theme.color.surface}
              style={{
                width: 44,
                height: 44,
                borderRadius: 22,
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <Icon
                name="close"
                size={17}
                weight="bold"
                color={theme.color.ink}
              />
            </Glass>
          </Tap>
        </View>
        <Icon name="camera" size={40} color={theme.color.accentText} />
        <Text
          accessibilityRole="header"
          style={[theme.text.title, { color: theme.color.ink }]}
        >
          {t("logging.scanner.permissionTitle")}
        </Text>
        <Text
          style={[
            theme.text.body,
            { color: theme.color.inkSecondary, marginBottom: theme.space.sm },
          ]}
        >
          {t("logging.scanner.permissionBody")}
        </Text>
        {/* Refused once for good, the system no longer asks: only its settings can. */}
        {permission.canAskAgain ? (
          <Button
            label={t("logging.scanner.allow")}
            onPress={() => void requestPermission()}
          />
        ) : (
          <Button
            label={t("common.openSettings")}
            onPress={() => void Linking.openSettings()}
          />
        )}
        <Button
          label={t("logging.scanner.typeCode")}
          variant="ghost"
          onPress={() => setTyping(true)}
        />
      </View>
    );
  }

  if (typing) {
    return (
      <KeyboardAvoidingView
        behavior={Platform.OS === "ios" ? "padding" : "height"}
        style={{ flex: 1, backgroundColor: theme.color.background }}
      >
        <View
          style={{
            paddingTop: insets.top + theme.space.sm,
            paddingHorizontal: theme.space.lg,
          }}
        >
          <Tap
            onPress={() => setTyping(false)}
            accessibilityLabel={t("logging.scanner.backToCamera")}
            style={{ alignSelf: "flex-start" }}
          >
            <Glass
              interactive
              fallback={theme.color.surface}
              style={{
                width: 44,
                height: 44,
                borderRadius: 22,
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <Icon
                name="back"
                size={17}
                weight="bold"
                color={theme.color.ink}
              />
            </Glass>
          </Tap>
        </View>

        <View
          style={{
            flex: 1,
            paddingHorizontal: theme.space.screen,
            paddingTop: theme.space.md,
            gap: theme.space.sm,
          }}
        >
          <Text
            accessibilityRole="header"
            style={[theme.text.title, { color: theme.color.ink }]}
          >
            {t("logging.scanner.typeTitle")}
          </Text>
          <Text
            style={[
              theme.text.body,
              { color: theme.color.inkSecondary, marginBottom: theme.space.sm },
            ]}
          >
            {t("logging.scanner.typeBody")}
          </Text>
          <TextInput
            value={typed}
            onChangeText={(text) =>
              setTyped(text.replace(/\D/g, "").slice(0, CODE_LENGTH.max))
            }
            keyboardType="number-pad"
            accessibilityLabel={t("logging.scanner.barcode")}
            autoFocus
            placeholder="3017620422003"
            placeholderTextColor={theme.color.inkTertiary}
            style={{
              minHeight: 60,
              borderRadius: theme.radius.card,
              borderCurve: "continuous",
              paddingHorizontal: 18,
              backgroundColor: theme.color.card,
              ...theme.font.rounded,
              fontSize: 26,
              letterSpacing: 2,
              color: theme.color.ink,
            }}
          />
        </View>

        <View
          style={{
            paddingHorizontal: theme.space.screen,
            paddingBottom: theme.space.md,
          }}
        >
          <Button
            label={t("logging.scanner.search")}
            disabled={typed.length < CODE_LENGTH.min}
            onPress={() => open(typed)}
          />
        </View>
      </KeyboardAvoidingView>
    );
  }

  return (
    <View style={{ flex: 1, backgroundColor: theme.overlay.camera }}>
      {focused && (
        <CameraView
          style={{ flex: 1 }}
          facing="back"
          barcodeScannerSettings={{
            barcodeTypes: ["ean13", "ean8", "upc_a", "upc_e"],
          }}
          onBarcodeScanned={({ data }) => void take(data)}
        />
      )}

      {/* The reticle is only paint: the scanner reads the whole frame. */}
      <View
        style={{
          position: "absolute",
          top: 0,
          left: 0,
          right: 0,
          bottom: 0,
          alignItems: "center",
          justifyContent: "center",
          gap: theme.space.lg,
        }}
        pointerEvents="none"
      >
        <View
          style={{
            width: 250,
            height: 150,
            borderRadius: 22,
            borderCurve: "continuous",
            borderWidth: 2,
            borderColor: "rgba(255, 255, 255, 0.85)",
          }}
        />
        <Glass
          dark
          style={{
            borderRadius: theme.radius.pill,
            paddingHorizontal: 14,
            paddingVertical: 7,
          }}
        >
          <Text
            accessibilityLiveRegion="polite"
            style={[theme.text.meta, { color: "#FFFFFF" }]}
          >
            {note ??
              (pending !== null
                ? t("logging.scanner.looking")
                : shopping
                  ? t("logging.scanner.shopHint")
                  : t("logging.scanner.hint"))}
          </Text>
        </Glass>
      </View>

      <View
        style={{
          position: "absolute",
          top: insets.top + 8,
          left: theme.space.lg,
          right: theme.space.lg,
          flexDirection: "row",
          justifyContent: "space-between",
        }}
      >
        <Tap
          onPress={() => router.back()}
          accessibilityLabel={t("common.close")}
        >
          <Glass
            dark
            interactive
            style={{
              width: 44,
              height: 44,
              borderRadius: 22,
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <Icon name="close" size={17} weight="bold" color="#FFFFFF" />
          </Glass>
        </Tap>
        <Tap
          onPress={() => router.push("/products")}
          accessibilityLabel={t("logging.scanner.searchByName")}
        >
          <Glass
            dark
            interactive
            style={{
              minHeight: 44,
              borderRadius: theme.radius.pill,
              paddingHorizontal: theme.space.lg,
              flexDirection: "row",
              alignItems: "center",
              gap: 6,
            }}
          >
            <Icon name="search" size={16} weight="bold" color="#FFFFFF" />
            <Text style={[theme.text.label, { color: "#FFFFFF" }]}>
              {t("logging.scanner.search")}
            </Text>
          </Glass>
        </Tap>
      </View>

      <View
        style={{
          position: "absolute",
          left: 10,
          right: 10,
          bottom: insets.bottom + 12,
          gap: theme.space.md,
        }}
        pointerEvents="box-none"
      >
        {/* Opaque on purpose: a verdict read in an aisle cannot depend on what the camera sees. */}
        {shopping && last !== undefined && (
          <View
            style={{
              backgroundColor: theme.color.card,
              borderRadius: theme.radius.card,
              borderCurve: "continuous",
              padding: 14,
              gap: theme.space.md,
            }}
          >
            <View
              style={{
                flexDirection: "row",
                alignItems: "center",
                gap: theme.space.md,
              }}
            >
              <View
                style={{
                  width: 50,
                  height: 50,
                  borderRadius: 14,
                  borderCurve: "continuous",
                  backgroundColor: theme.color.surface,
                  alignItems: "center",
                  justifyContent: "center",
                  overflow: "hidden",
                }}
              >
                {last.imageUrl === null ? (
                  <Icon
                    name="package"
                    size={24}
                    weight="light"
                    color={theme.color.inkTertiary}
                  />
                ) : (
                  <Image
                    source={{ uri: last.imageUrl }}
                    resizeMode="contain"
                    style={{
                      width: 50,
                      height: 50,
                      backgroundColor: "#FFFFFF",
                    }}
                  />
                )}
              </View>
              <View style={{ flex: 1, gap: 2 }}>
                <Text
                  numberOfLines={2}
                  style={[theme.text.label, { color: theme.color.ink }]}
                >
                  {last.name}
                </Text>
                <Text
                  style={[
                    theme.text.caption,
                    {
                      color:
                        onList === null
                          ? theme.color.inkSecondary
                          : theme.color.positiveText,
                    },
                  ]}
                >
                  {onList === null
                    ? t("logging.scanner.notOnList")
                    : t("logging.scanner.onList", { name: onList.name })}
                </Text>
              </View>
              <ScoreRing
                score={last.score}
                size={48}
                stroke={6}
                fontSize={16}
              />
            </View>

            <View style={{ flexDirection: "row", gap: theme.space.sm }}>
              <Button
                label={
                  onList === null
                    ? t("logging.scanner.addToList")
                    : t("logging.scanner.check")
                }
                accessibilityLabel={
                  onList === null
                    ? t("logging.scanner.addToList")
                    : t("logging.scanner.checkLabel")
                }
                onPress={() => {
                  if (onList === null) void add(last.name, null);
                  else void check(onList.id, true);
                  void Haptics.notificationAsync(
                    Haptics.NotificationFeedbackType.Success
                  );
                  say(
                    onList === null
                      ? t("logging.scanner.added")
                      : t("logging.scanner.checked")
                  );
                }}
                style={{ flex: 1, minHeight: 44 }}
              />
              <Button
                label={t("logging.scanner.page")}
                variant="secondary"
                accessibilityLabel={t("logging.scanner.pageLabel")}
                onPress={() => open(last.barcode)}
                style={{ flex: 1, minHeight: 44 }}
              />
            </View>
          </View>
        )}

        <View
          style={{
            flexDirection: "row",
            alignItems: "center",
            gap: theme.space.sm,
            paddingHorizontal: 4,
          }}
          pointerEvents="box-none"
        >
          {/* In shopping mode the list opened this scanner: it is right underneath. */}
          {shopping ? (
            <Tap
              onPress={() => router.back()}
              accessibilityLabel={t("logging.scanner.listLabel")}
              style={{ flex: 1 }}
            >
              <Glass
                dark
                interactive
                style={{
                  minHeight: 52,
                  borderRadius: theme.radius.pill,
                  flexDirection: "row",
                  alignItems: "center",
                  gap: theme.space.md,
                  paddingHorizontal: 18,
                }}
              >
                <Icon name="list" size={20} color="#FFFFFF" />
                <View>
                  <Text style={[theme.text.label, { color: "#FFFFFF" }]}>
                    {t("logging.scanner.list")}
                  </Text>
                  <Text
                    style={[
                      theme.text.caption,
                      { color: "rgba(255, 255, 255, 0.75)" },
                    ]}
                  >
                    {t("logging.scanner.left", { left, total: items.length })}
                  </Text>
                </View>
              </Glass>
            </Tap>
          ) : (
            <View style={{ flex: 1 }} />
          )}

          {products.length > 0 && (
            <Tap
              onPress={() => router.push("/session")}
              accessibilityLabel={t("logging.scanner.compareLabel")}
            >
              <Glass
                dark
                interactive
                style={{
                  minHeight: 52,
                  borderRadius: theme.radius.pill,
                  flexDirection: "row",
                  alignItems: "center",
                  gap: 10,
                  paddingLeft: 14,
                  paddingRight: 18,
                }}
              >
                <View style={{ flexDirection: "row" }}>
                  {products.slice(0, 3).map((product, index) => (
                    <View
                      key={product.barcode}
                      style={{
                        minWidth: 28,
                        height: 28,
                        paddingHorizontal: 4,
                        marginLeft: index === 0 ? 0 : -6,
                        borderRadius: 14,
                        borderWidth: 2,
                        borderColor: "#FFFFFF",
                        backgroundColor:
                          product.score === null
                            ? theme.color.inkTertiary
                            : bandColor(product.score.band, theme),
                        alignItems: "center",
                        justifyContent: "center",
                      }}
                    >
                      <Text
                        maxFontSizeMultiplier={1}
                        style={{
                          ...theme.font.rounded,
                          fontSize: 11,
                          color: theme.color.onBand,
                        }}
                      >
                        {product.score?.value ?? "?"}
                      </Text>
                    </View>
                  ))}
                </View>
                <View>
                  <Text style={[theme.text.label, { color: "#FFFFFF" }]}>
                    {t("logging.scanner.compare")}
                  </Text>
                  <Text
                    style={[
                      theme.text.caption,
                      { color: "rgba(255, 255, 255, 0.75)" },
                    ]}
                  >
                    {t("logging.scanner.products", { count: products.length })}
                  </Text>
                </View>
              </Glass>
            </Tap>
          )}
        </View>
      </View>
    </View>
  );
}
