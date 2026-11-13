import { useCameraPermissions } from "expo-camera";
import * as ImagePicker from "expo-image-picker";
import { router, useLocalSearchParams } from "expo-router";
import type { TFunction } from "i18next";
import { memo, useCallback, useEffect, useRef, useState } from "react";
import type { RefObject } from "react";
import { useTranslation } from "react-i18next";
import {
  ActivityIndicator,
  Image,
  Keyboard,
  Linking,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import Animated, {
  FadeOut,
  LinearTransition,
  ReduceMotion,
} from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { PlateCamera } from "@/camera/plate-camera";
import type { DepthShot, PlateCameraRef } from "@/camera/plate-camera";
import { Button } from "@/components/button";
import { Glass } from "@/components/glass";
import { Icon } from "@/components/icon";
import { PhotoConfirmation } from "@/components/photo-confirmation";
import { Tap } from "@/components/tap";
import { formatCalories } from "@/lib/format";
import { announceLogged } from "@/lib/logged";
import { productImage } from "@/lib/product";
import { useAnalysisStore } from "@/store/analysis";
import { useHabitsStore } from "@/store/habits";
import { useMeStore, quotaLabel } from "@/store/me";
import { useProductStore } from "@/store/product";
import type { Product } from "@/store/product";
import { arrive } from "@/theme/motion";
import type { Theme } from "@/theme/tokens";
import { useTheme } from "@/theme/use-theme";

const SETTLE = LinearTransition.springify()
  .duration(520)
  .dampingRatio(0.8)
  .reduceMotion(ReduceMotion.System);

const FILL = { flex: 1 };

/**
 * Whether the sensor can measure from here. No figure: nobody aims a camera
 * in centimetres. Past sixty the depth turns to noise, under twenty the frame
 * holds nothing but the plate's middle.
 */
type Band = "none" | "far" | "near" | "ok";

const bandOf = (cm: number): Band => {
  if (cm > 60) {
    return "far";
  }

  return cm < 20 ? "near" : "ok";
};

const bandColor = (theme: Theme, band: Band) => {
  if (band === "none") {
    return theme.overlay.onGlassDim;
  }

  return band === "ok" ? theme.color.positive : theme.color.accent;
};

const bandLabel = (t: TFunction, band: Band) => {
  if (band === "none") {
    return t("logging.camera.distance.none");
  }

  if (band === "far") {
    return t("logging.camera.distance.far");
  }

  return band === "near"
    ? t("logging.camera.distance.near")
    : t("logging.camera.distance.ok");
};

const DistanceComponent = ({ band }: { band: Band }) => {
  const theme = useTheme();
  const { t } = useTranslation();

  return (
    <Glass
      dark
      style={{
        alignItems: "center",
        borderRadius: theme.radius.pill,
        flexDirection: "row",
        gap: 7,
        minHeight: 36,
        paddingHorizontal: 14,
      }}
    >
      <View
        style={{
          backgroundColor: bandColor(theme, band),
          borderRadius: theme.radius.pill,
          height: 8,
          width: 8,
        }}
      />
      <Text style={[theme.text.meta, { color: theme.overlay.onGlass }]}>
        {bandLabel(t, band)}
      </Text>
    </Glass>
  );
};

const Distance = memo(DistanceComponent);

type FoundStatus =
  | "idle"
  | "loading"
  | "ready"
  | "unknown"
  | "error"
  | "logged";

/** The name of a product the base could not give. */
const foundFallback = (t: TFunction, status: FoundStatus) => {
  if (status === "unknown") {
    return t("logging.scanner.unknown");
  }

  return status === "error"
    ? t("logging.camera.found.unavailable")
    : t("logging.camera.found.detected");
};

/** The line under the name: the brand and energy, or what can be done without them. */
const foundDetail = (
  t: TFunction,
  product: Product | null,
  missing: boolean,
  status: FoundStatus
) => {
  if (product !== null) {
    return `${product.brand === null ? "" : `${product.brand} · `}${Math.round(product.kcalPer100)}\u00A0cal / 100\u00A0g`;
  }

  if (!missing) {
    return t("logging.camera.found.looking");
  }

  return status === "error"
    ? t("logging.camera.found.retryLater")
    : t("logging.camera.found.photoOrDescribe");
};

/** The fiche the card shows, only once it is the one for the code on screen. */
const productFor = (product: Product | null, barcode: string) =>
  product !== null && product.barcode === barcode ? product : null;

/** Where a meal goes: the past day it was opened for, or now. */
const dateParams = (date: string | undefined) =>
  date === undefined ? {} : { date };

/** Takes the picture, and keeps the shutter busy until it is in. */
const takeShot = async (
  camera: PlateCameraRef,
  setBusy: (busy: boolean) => void,
  setShot: (shot: DepthShot) => void
) => {
  setBusy(true);

  try {
    const taken = await camera.takePicture();

    if (!taken) {
      return;
    }

    setShot(taken);
  } finally {
    setBusy(false);
  }
};

/**
 * What the camera just read, named. The card carries the fiche rather than the
 * meal: a packet says nothing about how much of it is on the plate.
 */
const Found = ({
  barcode,
  product,
  status,
  onDismiss,
}: {
  barcode: string;
  product: Product | null;
  status: FoundStatus;
  onDismiss: () => void;
}) => {
  const theme = useTheme();
  const { t } = useTranslation();
  const image = product === null ? null : productImage(product);

  const missing =
    product === null && (status === "unknown" || status === "error");

  const open = () => router.push({ params: { barcode }, pathname: "/product" });

  return (
    <Glass
      dark
      style={{
        borderRadius: theme.radius.card,
        gap: 10,
        padding: 10,
        width: "100%",
      }}
    >
      <Tap
        onPress={open}
        disabled={missing}
        dim={false}
        // The same tap as "Voir la fiche", so VoiceOver reads the row as text and keeps one button.
        accessible={false}
        style={{ alignItems: "center", flexDirection: "row", gap: 10 }}
      >
        <View
          style={{
            alignItems: "center",
            backgroundColor: "#FFFFFF",
            borderRadius: theme.radius.tile,
            height: 44,
            justifyContent: "center",
            overflow: "hidden",
            width: 44,
          }}
        >
          {image === null ? (
            <Icon name="barcode" size={20} color={theme.overlay.ink} />
          ) : (
            <Image
              source={{ uri: image }}
              resizeMode="contain"
              style={{ height: 44, width: 44 }}
            />
          )}
        </View>
        <View style={{ flex: 1, minWidth: 0 }}>
          {product !== null && (
            <Text
              style={[
                theme.text.caption,
                { color: theme.overlay.onGlassDim, fontSize: 12 },
              ]}
            >
              {t("logging.camera.found.detected")}
            </Text>
          )}
          <Text
            numberOfLines={1}
            style={[theme.text.label, { color: theme.overlay.onGlass }]}
          >
            {/* Only a 404 means the base does not have it: an error is a fiche that could not be read. */}
            {product?.name ?? foundFallback(t, status)}
          </Text>
          <Text
            numberOfLines={1}
            style={[theme.text.caption, { color: theme.overlay.onGlassDim }]}
          >
            {foundDetail(t, product, missing, status)}
          </Text>
        </View>
      </Tap>
      <View style={{ flexDirection: "row", gap: 6 }}>
        <Tap
          onPress={onDismiss}
          accessibilityLabel={t("logging.camera.found.ignoreLabel")}
          style={{
            alignItems: "center",
            backgroundColor: "rgba(255, 255, 255, 0.16)",
            borderRadius: theme.radius.pill,
            flex: 1,
            justifyContent: "center",
            minHeight: 44,
          }}
        >
          <Text style={[theme.text.meta, { color: theme.overlay.onGlass }]}>
            {t("logging.camera.found.ignore")}
          </Text>
        </Tap>
        {/* The fiche, not the meal: a packet says nothing about how much of it is on the plate. */}
        {!missing && (
          <Tap
            onPress={open}
            accessibilityLabel={
              product === null
                ? t("logging.camera.found.openLabel")
                : t("logging.camera.found.openNamed", { name: product.name })
            }
            style={{
              alignItems: "center",
              backgroundColor: theme.color.primaryFill,
              borderRadius: theme.radius.pill,
              flex: 2,
              justifyContent: "center",
              minHeight: 44,
            }}
          >
            <Text style={[theme.text.meta, { color: theme.color.onPrimary }]}>
              {t("logging.scanner.pageLabel")}
            </Text>
          </Tap>
        )}
      </View>
    </Glass>
  );
};

/**
 * The sentence, kept here so typing redraws this drawer and not the camera.
 * The letters also live in `draft`, so closing the drawer loses none of them.
 */
const WritingComponent = ({
  draft,
  date,
  onDraft,
  onCancel,
}: {
  draft: RefObject<string>;
  date?: string;
  onDraft: (value: string) => void;
  onCancel: () => void;
}) => {
  const theme = useTheme();
  const { t } = useTranslation();
  const [text, setText] = useState(draft.current);
  const written = text.trim();

  /**
   * The sentence leaves from this screen. The result sheet is the same one a
   * photo lands on, which is why the text travels with it: the sheet says
   * what it is chewing on.
   */
  const describe = () => {
    if (written.length < 2) {
      return;
    }

    Keyboard.dismiss();
    router.back();
    router.push({
      params: date === undefined ? { q: written } : { date, q: written },
      pathname: "/log",
    });
  };

  return (
    <>
      <View
        style={{ alignItems: "center", flexDirection: "row", minHeight: 44 }}
      >
        <Text
          accessibilityRole="header"
          style={[
            theme.text.bodyStrong,
            {
              color: theme.color.ink,
              left: 0,
              position: "absolute",
              right: 0,
              textAlign: "center",
            },
          ]}
        >
          {t("logging.log.title")}
        </Text>
        <Tap
          onPress={onCancel}
          accessibilityLabel={t("logging.camera.backToPhoto")}
          hitSlop={8}
          style={{ justifyContent: "center", minHeight: 44 }}
        >
          <Text style={[theme.text.body, { color: theme.color.accentText }]}>
            {t("common.cancel")}
          </Text>
        </Tap>
      </View>
      <TextInput
        value={text}
        onChangeText={(value) => {
          onDraft(value);
          setText(value);
        }}
        autoFocus
        multiline
        returnKeyType="send"
        placeholder={t("logging.log.placeholder")}
        placeholderTextColor={theme.color.inkSecondary}
        accessibilityLabel={t("logging.log.inputLabel")}
        style={{
          backgroundColor: theme.color.surface,
          borderCurve: "continuous",
          borderRadius: 18,
          minHeight: 72,
          paddingBottom: 12,
          paddingHorizontal: 14,
          paddingTop: 12,
          ...theme.text.body,
          color: theme.color.ink,
          textAlignVertical: "top",
        }}
      />
      <View style={{ alignItems: "center", flexDirection: "row", gap: 10 }}>
        <Tap
          onPress={() => {
            router.back();
            router.push({
              params: {
                ...(written.length > 0 && { q: written }),
                ...(date !== undefined && { date }),
              },
              pathname: "/manual",
            });
          }}
          style={{
            alignItems: "center",
            flex: 1,
            flexDirection: "row",
            gap: 6,
            minHeight: 44,
          }}
        >
          <Icon name="pencil" size={15} color={theme.color.accentText} />
          <Text style={[theme.text.label, { color: theme.color.accentText }]}>
            {t("logging.log.manualShort")}
          </Text>
        </Tap>
        <Button
          label={t("logging.photoConfirmation.analyse")}
          disabled={written.length < 2}
          onPress={describe}
          accessibilityLabel={t("logging.camera.analyseMeal")}
        />
      </View>
    </>
  );
};

const Writing = memo(WritingComponent);

/** One tap, no model: the cheapest way in must not be the deepest. */
const HabitListComponent = () => {
  const theme = useTheme();
  const { t } = useTranslation();
  const habits = useHabitsStore((state) => state.habits);
  const logging = useHabitsStore((state) => state.logging);
  const [failed, setFailed] = useState(false);

  const again = async (id: string) => {
    // Two taps in one frame both arrive before the rows grey out.
    if (useHabitsStore.getState().logging !== null) {
      return;
    }

    setFailed(false);
    const result = await useHabitsStore.getState().log(id);

    if (result.status === "error") {
      setFailed(true);

      return;
    }

    router.back();
    announceLogged(result);
  };

  if (habits.length === 0) {
    return (
      <Text
        style={[
          theme.text.caption,
          {
            color: theme.color.inkSecondary,
            paddingRight: theme.space.lg,
            paddingVertical: theme.space.md,
          },
        ]}
      >
        {t("logging.camera.noHabits")}
      </Text>
    );
  }

  return (
    <ScrollView style={{ maxHeight: 280 }} showsVerticalScrollIndicator={false}>
      {failed && (
        <Text
          accessibilityRole="alert"
          style={[
            theme.text.caption,
            {
              color: theme.color.danger,
              paddingRight: theme.space.lg,
              paddingTop: 10,
            },
          ]}
        >
          {t("logging.log.habitFailed")}
        </Text>
      )}
      {habits.map((habit, index) => (
        <Tap
          key={habit.id}
          disabled={logging !== null}
          dim={logging !== habit.id}
          onPress={() => {
            void again(habit.id);
          }}
          accessibilityLabel={t("logging.log.again", { title: habit.title })}
          accessibilityState={{
            busy: logging === habit.id,
            disabled: logging !== null,
          }}
          style={{
            alignItems: "center",
            borderTopColor: theme.color.line,
            borderTopWidth: index === 0 ? 0 : StyleSheet.hairlineWidth,
            flexDirection: "row",
            gap: 10,
            minHeight: 56,
            paddingRight: theme.space.md,
            paddingVertical: 9,
          }}
        >
          {habit.favorite && (
            <Icon
              name="star"
              size={13}
              weight="light"
              color={theme.color.accent}
              fill={theme.color.accent}
            />
          )}
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text
              numberOfLines={2}
              style={[
                theme.text.label,
                { color: theme.color.ink, fontWeight: "400" },
              ]}
            >
              {habit.title}
            </Text>
            <Text
              style={[theme.text.caption, { color: theme.color.inkSecondary }]}
            >
              {habit.detail}
            </Text>
          </View>
          <Text
            style={[theme.text.caption, { color: theme.color.inkSecondary }]}
          >
            {formatCalories(habit.totalKcal)}
          </Text>
          <View
            style={{
              alignItems: "center",
              backgroundColor: theme.color.surface,
              borderRadius: 15,
              height: 30,
              justifyContent: "center",
              width: 30,
            }}
          >
            {logging === habit.id ? (
              <ActivityIndicator size="small" color={theme.color.accentText} />
            ) : (
              <Icon
                name="plus"
                size={14}
                weight="bold"
                color={theme.color.accentText}
              />
            )}
          </View>
        </Tap>
      ))}
    </ScrollView>
  );
};

const HabitList = memo(HabitListComponent);

const CameraScreen = () => {
  const theme = useTheme();
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  // A past day to add to (YYYY-MM-DD); without it the meal is eaten now.
  const { date } = useLocalSearchParams<{ date?: string }>();
  const camera = useRef<PlateCameraRef>(null);
  const [permission, requestPermission] = useCameraPermissions();
  const [busy, setBusy] = useState(false);
  // The shot the person is still looking at: analysis waits for their tap.
  const [shot, setShot] = useState<DepthShot | null>(null);
  const [barcode, setBarcode] = useState<string | null>(null);
  // The code someone waved away: seeing it again must not bring its card back.
  const ignored = useRef<string | null>(null);
  // The sensor speaks twice a second; only a change of band redraws.
  const [band, setBand] = useState<Band>("none");
  const [writing, setWriting] = useState(false);
  const draft = useRef("");
  const [showing, setShowing] = useState(false);
  const [keyboard, setKeyboard] = useState(0);
  const analysePhoto = useAnalysisStore((state) => state.analysePhoto);
  const analyses = useMeStore((state) => state.analyses);
  const loadMe = useMeStore((state) => state.load);
  const loadHabits = useHabitsStore((state) => state.load);
  const product = useProductStore((state) => state.product);
  const productStatus = useProductStore((state) => state.status);
  const lookup = useProductStore((state) => state.lookup);

  useEffect(() => {
    void loadMe();
    void loadHabits();
  }, [loadMe, loadHabits]);

  // The packaging answers for itself: the card names the product where it was
  // read, so nobody leaves the camera to find out what they just pointed at.
  useEffect(() => {
    if (barcode !== null) {
      void lookup(barcode);
    }
  }, [barcode, lookup]);

  // The drawer rides on the keyboard rather than being covered by it: this
  // screen is one view, and writing must not send anyone to another.
  useEffect(() => {
    const ios = Platform.OS === "ios";

    const up = Keyboard.addListener(
      ios ? "keyboardWillShow" : "keyboardDidShow",
      (event) => setKeyboard(event.endCoordinates.height)
    );

    const down = Keyboard.addListener(
      ios ? "keyboardWillHide" : "keyboardDidHide",
      () => setKeyboard(0)
    );

    return () => {
      up.remove();
      down.remove();
    };
  }, []);

  // A product, a habit or a search logs now: a past day keeps to the photo and the words.
  const onBarcode = useCallback(
    (data: string) => {
      if (date === undefined) {
        setBarcode(
          (current) => current ?? (data === ignored.current ? null : data)
        );
      }
    },
    [date]
  );

  const onDistance = useCallback((cm: number) => setBand(bandOf(cm)), []);

  const send = (
    base64: string,
    note?: string,
    depth: DepthShot["depth"] = null
  ) => {
    // What the LiDAR measured travels with the shot: no pixel can say it.
    // A full-screen modal cannot be replaced by a sheet: it closes, and the sheet opens.
    router.back();
    router.push({
      params: dateParams(date),
      pathname: "/log",
    });
    void analysePhoto(
      base64,
      note,
      depth ?? undefined,
      date === undefined ? undefined : new Date(`${date}T12:00:00`)
    );
  };

  const pickFromGallery = async () => {
    const chosen = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ["images"],
      quality: 1,
    });

    if (chosen.canceled || !chosen.assets[0]) {
      return;
    }

    setShot({ depth: null, uri: chosen.assets[0].uri });
  };

  const shoot = async () => {
    if (busy || !camera.current) {
      return;
    }

    await takeShot(camera.current, setBusy, setShot);
  };

  if (shot !== null) {
    return (
      <PhotoConfirmation
        shot={shot}
        remaining={analyses?.remaining ?? null}
        onAnalyse={send}
        onClose={() => router.back()}
        onRetake={() => {
          setShot(null);
          setBarcode(null);
          setBand("none");
        }}
      />
    );
  }

  if (!permission) {
    return (
      <View
        style={{
          alignItems: "center",
          backgroundColor: theme.overlay.camera,
          flex: 1,
          justifyContent: "center",
        }}
      >
        <ActivityIndicator color={theme.color.accent} />
      </View>
    );
  }

  if (!permission.granted) {
    return (
      <View
        style={{
          alignItems: "center",
          backgroundColor: theme.color.background,
          flex: 1,
          justifyContent: "center",
          paddingHorizontal: 32,
        }}
      >
        <View
          style={{
            alignItems: "center",
            backgroundColor: theme.color.surface,
            borderRadius: 26,
            height: 52,
            justifyContent: "center",
            width: 52,
          }}
        >
          <Icon name="camera" size={24} color={theme.color.accentText} />
        </View>
        <Text
          accessibilityRole="header"
          style={[
            theme.text.heading,
            {
              color: theme.color.ink,
              marginTop: theme.space.md,
              textAlign: "center",
            },
          ]}
        >
          {t("logging.camera.permissionTitle")}
        </Text>
        <Text
          style={[
            theme.text.body,
            {
              color: theme.color.inkSecondary,
              marginTop: theme.space.sm,
              textAlign: "center",
            },
          ]}
        >
          {t("logging.camera.permissionBody")}
        </Text>
        <View
          style={{
            alignSelf: "stretch",
            gap: theme.space.sm,
            marginTop: theme.space.xl,
          }}
        >
          {/* Refused once for good, the system no longer asks: only its settings can. */}
          {permission.canAskAgain ? (
            <Button
              label={t("logging.scanner.allow")}
              onPress={() => {
                void requestPermission();
              }}
            />
          ) : (
            <Button
              label={t("common.openSettings")}
              onPress={() => {
                void Linking.openSettings();
              }}
            />
          )}
          <Button
            label={t("logging.camera.writeInstead")}
            variant="secondary"
            icon="keyboard"
            onPress={() => {
              router.back();
              router.push({
                params: dateParams(date),
                pathname: "/log",
              });
            }}
          />
        </View>
        <Tap
          onPress={() => router.back()}
          accessibilityLabel={t("common.close")}
          style={{
            left: theme.space.screen,
            position: "absolute",
            top: insets.top + theme.space.sm,
          }}
        >
          <Glass
            interactive
            style={{
              alignItems: "center",
              borderRadius: 22,
              height: 44,
              justifyContent: "center",
              width: 44,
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
    );
  }

  const quota = quotaLabel(analyses);

  const segment = {
    alignItems: "center" as const,
    flex: 1,
    flexDirection: "row" as const,
    gap: 6,
    justifyContent: "center" as const,
    minHeight: 44,
  };

  const divider = (
    <View
      style={{
        backgroundColor: theme.overlay.onGlassDim,
        height: 22,
        width: StyleSheet.hairlineWidth,
      }}
    />
  );

  return (
    <View style={{ backgroundColor: theme.overlay.camera, flex: 1 }}>
      <PlateCamera
        ref={camera}
        style={FILL}
        onBarcode={onBarcode}
        onDistance={onDistance}
      />

      <View
        style={{
          gap: theme.space.md,
          left: theme.space.screen,
          position: "absolute",
          right: theme.space.screen,
          top: insets.top + theme.space.sm,
        }}
      >
        <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
          <Tap
            onPress={() => router.back()}
            accessibilityLabel={t("common.close")}
          >
            <Glass
              dark
              interactive
              style={{
                alignItems: "center",
                borderRadius: 22,
                height: 44,
                justifyContent: "center",
                width: 44,
              }}
            >
              <Icon
                name="close"
                size={17}
                weight="bold"
                color={theme.overlay.onGlass}
              />
            </Glass>
          </Tap>
          <Tap
            onPress={() => {
              void pickFromGallery();
            }}
            accessibilityLabel={t("logging.camera.pickPhoto")}
          >
            <Glass
              dark
              interactive
              style={{
                alignItems: "center",
                borderRadius: 22,
                flexDirection: "row",
                gap: 6,
                minHeight: 44,
                paddingHorizontal: theme.space.lg,
              }}
            >
              <Icon name="photo" size={17} color={theme.overlay.onGlass} />
              <Text style={[theme.text.meta, { color: theme.overlay.onGlass }]}>
                {t("logging.camera.gallery")}
              </Text>
            </Glass>
          </Tap>
        </View>

        {!writing && (
          <Animated.View layout={SETTLE} style={{ alignItems: "center" }}>
            {barcode === null ? (
              <Distance band={band} />
            ) : (
              <Found
                barcode={barcode}
                product={productFor(product, barcode)}
                status={productStatus}
                onDismiss={() => {
                  ignored.current = barcode;
                  setBarcode(null);
                }}
              />
            )}
          </Animated.View>
        )}
      </View>

      {writing && (
        <Tap
          onPress={() => {
            setWriting(false);
            Keyboard.dismiss();
          }}
          accessibilityLabel={t("logging.camera.backToPhoto")}
          style={{
            backgroundColor: theme.overlay.scrim,
            bottom: 0,
            left: 0,
            position: "absolute",
            right: 0,
            top: 0,
          }}
        />
      )}

      <View
        style={{
          bottom:
            keyboard > 0
              ? keyboard + theme.space.sm
              : insets.bottom + theme.space.sm,
          gap: theme.space.md,
          left: theme.space.screen,
          position: "absolute",
          right: theme.space.screen,
        }}
      >
        {writing ? (
          <View
            style={{
              backgroundColor: theme.color.card,
              borderCurve: "continuous",
              borderRadius: theme.radius.sheet,
              gap: theme.space.md,
              marginHorizontal: -theme.space.sm,
              paddingBottom: theme.space.lg,
              paddingHorizontal: theme.space.lg,
              paddingTop: theme.space.xs,
            }}
          >
            <Writing
              draft={draft}
              date={date}
              onDraft={(value) => {
                draft.current = value;
              }}
              onCancel={() => {
                setWriting(false);
                Keyboard.dismiss();
              }}
            />
          </View>
        ) : (
          <>
            <View
              style={{
                alignItems: "center",
                gap: theme.space.md,
                marginBottom: theme.space.sm,
              }}
            >
              {quota !== null && (
                <Text
                  style={[
                    theme.text.caption,
                    {
                      color: "#FFFFFF",
                      textShadowColor: "rgba(0, 0, 0, 0.6)",
                      textShadowRadius: 6,
                    },
                  ]}
                >
                  {quota}
                </Text>
              )}
              <Tap
                onPress={() => {
                  void shoot();
                }}
                accessibilityLabel={t("logging.camera.shoot")}
                accessibilityState={{ busy }}
                style={{
                  alignItems: "center",
                  borderColor: "#FFFFFF",
                  borderRadius: 38,
                  borderWidth: 4,
                  height: 76,
                  justifyContent: "center",
                  width: 76,
                }}
              >
                <View
                  style={{
                    alignItems: "center",
                    backgroundColor: "#FFFFFF",
                    borderRadius: 30,
                    height: 60,
                    justifyContent: "center",
                    width: 60,
                  }}
                >
                  {busy && <ActivityIndicator color={theme.overlay.ink} />}
                </View>
              </Tap>
            </View>

            {/*
              The other ways in, a detached panel over the capsule: the plate is
              still the gesture this screen is for, and repeating a meal is one
              tap rather than a screen away.
            */}
            {showing && (
              <Animated.View
                entering={arrive()}
                exiting={FadeOut.duration(140).reduceMotion(
                  ReduceMotion.System
                )}
                style={{
                  backgroundColor: theme.color.card,
                  borderCurve: "continuous",
                  borderRadius: theme.radius.card,
                  marginHorizontal: -theme.space.sm,
                  overflow: "hidden",
                  paddingLeft: theme.space.lg,
                  paddingVertical: theme.space.xs,
                }}
              >
                <HabitList />
              </Animated.View>
            )}

            <Glass
              dark
              style={{
                alignItems: "center",
                borderRadius: 26,
                flexDirection: "row",
                minHeight: 52,
                paddingHorizontal: 4,
              }}
            >
              <Tap
                onPress={() => setWriting(true)}
                accessibilityLabel={t("logging.camera.describeLabel")}
                style={segment}
              >
                <Icon name="keyboard" size={16} color={theme.overlay.onGlass} />
                <Text
                  style={[theme.text.meta, { color: theme.overlay.onGlass }]}
                >
                  {t("logging.camera.describe")}
                </Text>
              </Tap>
              {date === undefined && (
                <>
                  {divider}
                  <Tap
                    onPress={() => setShowing((open) => !open)}
                    accessibilityLabel={
                      showing
                        ? t("logging.camera.hideHabits")
                        : t("logging.camera.showHabits")
                    }
                    accessibilityState={{ expanded: showing }}
                    style={segment}
                  >
                    <Icon
                      name="star"
                      size={15}
                      weight="light"
                      color={
                        showing ? theme.color.accent : theme.overlay.onGlass
                      }
                      fill={showing ? theme.color.accent : "none"}
                    />
                    <Text
                      style={[
                        theme.text.meta,
                        {
                          color: showing
                            ? theme.color.accent
                            : theme.overlay.onGlass,
                        },
                      ]}
                    >
                      {t("logging.camera.habits")}
                    </Text>
                  </Tap>
                  {divider}
                  {/* The packaging is not always to hand, and a name is enough. */}
                  <Tap
                    onPress={() => router.push("/products")}
                    accessibilityLabel={t("logging.scanner.searchByName")}
                    style={segment}
                  >
                    <Icon
                      name="search"
                      size={16}
                      color={theme.overlay.onGlass}
                    />
                    <Text
                      style={[
                        theme.text.meta,
                        { color: theme.overlay.onGlass },
                      ]}
                    >
                      {t("logging.scanner.search")}
                    </Text>
                  </Tap>
                </>
              )}
            </Glass>
          </>
        )}
      </View>
    </View>
  );
};

export default CameraScreen;
