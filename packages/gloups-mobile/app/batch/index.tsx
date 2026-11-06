import { Tap } from '@/components/Tap';
import { memo, useCallback, useEffect, useMemo, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { router } from 'expo-router';
import { useShallow } from 'zustand/react/shallow';
import { Button } from '@/components/Button';
import { Eyebrow } from '@/components/Eyebrow';
import { BottomBar } from '@/components/BottomBar';
import { Icon } from '@/components/Icon';
import { SheetHeader } from '@/components/SheetHeader';
import { dishesFor, type Batch, type BatchMoment, type BatchRecipe, type BatchStep } from '@gloups/contracts';
import { useTheme } from '@/theme/useTheme';
import { useBatchStore } from '@/store/batch';
import { APPLIANCE_LABEL } from '@/lib/kitchen';
import { formatKcal } from '@/lib/format';
import { MACROS } from '@/lib/macros';
import { CookingLoader, CookingSkeleton } from '@/components/CookingLoader';
import { DishArt } from '@/components/DishArt';

/** About how long one dish of a session takes to write, for the bar to keep pace. */
const DISH_MS = 25_000;
const BOX_MOMENTS: BatchMoment[] = ['lunch', 'dinner', 'snack'];
const WEEKDAY = new Intl.DateTimeFormat('fr-FR', { weekday: 'short' });
const LONG_DAY = new Intl.DateTimeFormat('fr-FR', { weekday: 'long', day: 'numeric' });
/** A snack box is the dessert, and is called that here. */
const MOMENT_LABEL: Record<BatchMoment, string> = { lunch: 'Déjeuner', dinner: 'Dîner', snack: 'Dessert' };

function dayLabel(key: string, format = WEEKDAY): string {
  return format.format(new Date(`${key}T12:00:00`));
}

function hours(minutes: number): string {
  const rest = minutes % 60;
  return rest === 0 ? `${minutes / 60}\u00a0h` : `${Math.floor(minutes / 60)}\u00a0h\u00a0${rest}`;
}

/** The days a storage serves, "lun." or "lun. à mer.", from dates already in order. */
function span(dates: string[]): string {
  return dates.length === 1 ? dayLabel(dates[0]) : `${dayLabel(dates[0])} à ${dayLabel(dates[dates.length - 1])}`;
}

const RecipeRow = memo(function RecipeRow({
  recipe,
  index,
  first,
  people = 1,
  detail,
  onSwap,
}: {
  recipe: BatchRecipe;
  index?: number;
  first: boolean;
  /** Everyone at the table: each of them gets a box of every portion. */
  people?: number;
  /** What the dish needs and how it is made, once the whole proposal is written. */
  detail?: { shopping: Batch['shopping']; steps: BatchStep[] };
  /** Offered once the proposal is complete: one dish out, the rest kept. */
  onSwap?: (index: number) => void;
}) {
  const theme = useTheme();
  const [open, setOpen] = useState(false);
  const paragraph = [theme.text.body, { color: theme.color.ink }];

  return (
    <View>
      {!first && <View style={{ height: StyleSheet.hairlineWidth, marginLeft: 76, backgroundColor: theme.color.line }} />}
      <Tap
        disabled={detail === undefined}
        dim={false}
        onPress={() => setOpen((shown) => !shown)}
        accessibilityLabel={detail === undefined ? recipe.title : open ? `Masquer le détail de ${recipe.title}` : `Voir le détail de ${recipe.title}`}
        accessibilityState={detail === undefined ? undefined : { expanded: open }}
        style={{ flexDirection: 'row', alignItems: 'center', gap: theme.space.md, paddingHorizontal: theme.space.lg, paddingVertical: 10 }}
      >
        <DishArt title={recipe.title} mealType={recipe.mealType ?? 'lunch'} size={48} radius={12} />
        <View style={{ flex: 1 }}>
          <Text style={[theme.text.label, { color: theme.color.ink }]}>{recipe.title}</Text>
          <Text style={[theme.text.caption, { color: theme.color.inkSecondary }]}>
            {[
              recipe.mealType === null ? null : MOMENT_LABEL[recipe.mealType],
              `${recipe.portions * people} ${recipe.portions * people > 1 ? 'boîtes' : 'boîte'}`,
              `${formatKcal(recipe.totalKcal)}\u00a0cal par boîte`,
            ]
              .filter((part) => part !== null)
              .join(' · ')}
          </Text>
          {recipe.why !== '' && (
            <Text numberOfLines={open ? undefined : 2} style={[theme.text.caption, { color: theme.color.inkSecondary }]}>
              {recipe.why}
            </Text>
          )}
        </View>
        {detail !== undefined && (
          <View style={{ transform: [{ rotate: open ? '90deg' : '0deg' }] }}>
            <Icon name="chevron" size={13} weight="bold" color={theme.color.inkTertiary} />
          </View>
        )}
      </Tap>
      {open && detail !== undefined && (
        <View style={{ gap: theme.space.md, paddingLeft: 76, paddingRight: theme.space.lg, paddingBottom: theme.space.lg }}>
          <View style={{ flexDirection: 'row', backgroundColor: theme.color.surface, borderRadius: theme.radius.tile, paddingVertical: theme.space.sm }}>
            {MACROS.map((macro) => (
              <View
                key={macro.key}
                accessible
                accessibilityLabel={`${macro.label}, ${Math.round(recipe[`${macro.key}G`])} grammes`}
                style={{ flex: 1, alignItems: 'center' }}
              >
                <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.6} style={[theme.text.figure, { fontSize: 15, lineHeight: 20, color: theme.color[`${macro.key}Text`] }]}>
                  {`${Math.round(recipe[`${macro.key}G`])}\u00a0g`}
                </Text>
                <Text maxFontSizeMultiplier={1.3} style={[theme.text.caption, { fontSize: 12, color: theme.color.inkSecondary }]}>
                  {macro.short}
                </Text>
              </View>
            ))}
          </View>
          <Text style={[theme.text.caption, { color: theme.color.inkSecondary }]}>
            {[...recipe.appliances.map((appliance) => APPLIANCE_LABEL[appliance]), recipe.freezes ? 'Se congèle' : 'Frigo seulement'].join(' · ')}
          </Text>

          <View style={{ gap: theme.space.xxs }}>
            <Eyebrow>Ingrédients</Eyebrow>
            {detail.shopping.map((line) => (
              <Text key={line.name} style={paragraph}>
                {`${line.name}${line.quantity === null ? '' : `, ${line.quantity}`}${line.recipes.length > 1 ? ' (pour plusieurs plats)' : ''}`}
              </Text>
            ))}
          </View>
          {detail.steps.length > 0 && (
            <View style={{ gap: theme.space.xxs }}>
              <Eyebrow>Préparation</Eyebrow>
              {detail.steps.map((step, at) => (
                <Text key={step.text} style={paragraph}>
                  {`${at + 1}. ${step.text}`}
                </Text>
              ))}
            </View>
          )}
          <View style={{ gap: theme.space.xxs }}>
            <Eyebrow>Le jour même</Eyebrow>
            <Text style={paragraph}>{recipe.finish === null ? recipe.reheat : `${recipe.reheat}. ${recipe.finish}`}</Text>
          </View>
          {onSwap !== undefined && index !== undefined && (
            <Tap
              onPress={() => onSwap(index)}
              accessibilityLabel={`Changer ${recipe.title}`}
              style={{ alignSelf: 'flex-start', minHeight: 44, justifyContent: 'center' }}
            >
              <Text style={[theme.text.body, { color: theme.color.accentText }]}>Changer ce plat</Text>
            </Tap>
          )}
        </View>
      )}
    </View>
  );
});

/**
 * A batch session read over before it is said yes to: its dishes, each one
 * swappable, and the week its boxes fill. The week and the cooking day are
 * chosen on the week screen; saying yes plans every box and fills the list.
 */
export default function BatchScreen() {
  const theme = useTheme();
  const { status, recipes, draft, request, swapping } = useBatchStore(
    useShallow((state) => ({
      status: state.status,
      recipes: state.recipes,
      draft: state.draft,
      request: state.request,
      swapping: state.swapping,
    })),
  );
  const { again, confirm, discard } = useBatchStore.getState();
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    // A proposal composed earlier, or finished after the stream was cut.
    void useBatchStore.getState().loadDraft();
    // Nobody is left to watch a session being recovered once the screen is gone.
    return () => useBatchStore.getState().stopRecovery();
  }, []);
  const swapOne = useCallback((index: number) => void useBatchStore.getState().swap(index), []);

  // The dishes the server will write for these boxes, as it counts them; a swap writes one.
  const dishes = useMemo(
    () =>
      swapping
        ? 1
        : request === null
          ? 2
          : BOX_MOMENTS.reduce(
              (total, moment) => total + dishesFor(moment, request.slots.filter((slot) => slot.mealType === moment).length),
              0,
            ),
    [swapping, request],
  );

  const boxesByDay = useMemo(() => {
    if (draft === null) return [];
    const days = new Map<string, { mealType: BatchMoment; recipe: BatchRecipe; freezer: boolean }[]>();
    for (const box of draft.boxes) {
      const list = days.get(box.date) ?? [];
      list.push({ mealType: box.mealType as BatchMoment, recipe: draft.recipes[box.recipe], freezer: box.storage === 'freezer' });
      days.set(box.date, list);
    }
    return [...days];
  }, [draft]);

  // Built once per proposal, so opening a dish does not rebuild the others.
  const details = useMemo(
    () =>
      draft?.recipes.map((recipe, index) => ({
        shopping: draft.shopping.filter((line) => line.recipes.includes(index)),
        steps: draft.steps.filter((step) => step.recipe === index),
      })) ?? [],
    [draft],
  );

  // The days each storage serves, in the order they come.
  const storage = useMemo(() => {
    const fridge = new Set<string>();
    const freezer = new Set<string>();
    for (const box of draft?.boxes ?? []) (box.storage === 'freezer' ? freezer : fridge).add(box.date);
    return { fridge: [...fridge].sort(), freezer: [...freezer].sort() };
  }, [draft]);

  const setup = status === 'idle' || status === 'error' || status === 'quota';
  const card = { backgroundColor: theme.color.card, borderRadius: theme.radius.card, borderCurve: 'continuous', overflow: 'hidden' } as const;
  const secondary = [theme.text.body, { color: theme.color.inkSecondary }];

  return (
    <View style={{ flex: 1, backgroundColor: theme.color.background }}>
      <SheetHeader onClose={() => router.back()} />

      <ScrollView
        contentContainerStyle={{ paddingTop: theme.space.xs, paddingHorizontal: theme.space.screen, paddingBottom: 24, gap: theme.space.xl }}
      >
        <View style={{ gap: theme.space.xxs }}>
          <Text accessibilityRole="header" style={[theme.text.title, { color: theme.color.ink }]}>
            Batch cooking
          </Text>
          {status === 'ready' && draft !== null ? (
            <>
              <Text style={secondary}>
                {`${draft.boxes.length * draft.people} boîtes en ${hours(draft.minutes)}, ${dayLabel(draft.cookDate, LONG_DAY)}`}
              </Text>
              {draft.inBox && (
                <Text style={[theme.text.caption, { color: theme.color.inkSecondary, marginTop: theme.space.xs }]}>
                  Tout se prépare cru, chaque boîte cuit le jour où tu la manges.
                </Text>
              )}
            </>
          ) : (
            <Text style={secondary}>
              Une session en cuisine, des boîtes pour les jours suivants.
            </Text>
          )}
        </View>

        {setup && (status === 'quota' || status === 'error') && (
          <Text accessibilityLiveRegion="polite" style={[theme.text.body, { color: theme.color.ink }]}>
            {status === 'quota'
              ? 'Tes demandes de la semaine sont passées. Elles reviennent lundi.'
              : "Ta session n'a pas pu se composer. Réessaie, rien n'a été décompté."}
          </Text>
        )}

        {(status === 'composing' || status === 'recovering') && (
          <>
            <CookingLoader
              done={Math.min(recipes.length, dishes)}
              total={dishes + 1}
              stepMs={DISH_MS}
              lines={status === 'recovering' ? ["Ta session finit de s'écrire, je la récupère"] : undefined}
              caption={recipes.length < dishes ? `${recipes.length} sur ${dishes} plats` : 'le déroulé'}
            />
            <View style={card}>
              {recipes.map((recipe, index) => (
                <RecipeRow key={recipe.title} recipe={recipe} first={index === 0} />
              ))}
              {Array.from({ length: Math.max(0, dishes - recipes.length) }, (unused, index) => (
                <CookingSkeleton key={index} size={48} delay={index * 250} />
              ))}
              {recipes.length >= dishes && <CookingSkeleton label="Le déroulé de la session" size={48} />}
            </View>
          </>
        )}

        {status === 'ready' && draft !== null && (
          <>
            <View style={card}>
              {draft.recipes.map((recipe, index) => (
                <RecipeRow
                  key={recipe.title}
                  recipe={recipe}
                  index={index}
                  first={index === 0}
                  people={draft.people}
                  detail={details[index]}
                  onSwap={swapOne}
                />
              ))}
            </View>

            <View style={{ gap: 6 }}>
              <Eyebrow style={{ paddingHorizontal: theme.space.lg }}>Ta semaine</Eyebrow>
              <View style={[card, { flexDirection: 'row', paddingHorizontal: theme.space.sm, paddingVertical: theme.space.md }]}>
                {boxesByDay.map(([date, boxes]) => (
                  <View
                    key={date}
                    accessible
                    accessibilityLabel={`${dayLabel(date, LONG_DAY)}\u00a0: ${boxes
                      .map((box) => `${MOMENT_LABEL[box.mealType]}, ${box.recipe.title}${box.freezer ? ', congélateur' : ''}`)
                      .join('\u202f; ')}`}
                    style={{ flex: 1, alignItems: 'center', gap: theme.space.xs }}
                  >
                    <Text maxFontSizeMultiplier={1.2} numberOfLines={1} style={[theme.text.caption, { color: theme.color.inkSecondary }]}>
                      {dayLabel(date)}
                    </Text>
                    {boxes.map((box) => (
                      <View
                        key={box.mealType}
                        style={{ borderRadius: 10, borderWidth: 2, borderColor: box.freezer ? theme.color.inkTertiary : 'transparent', opacity: box.freezer ? 0.7 : 1 }}
                      >
                        <DishArt title={box.recipe.title} mealType={box.mealType} size={34} radius={8} />
                      </View>
                    ))}
                  </View>
                ))}
              </View>
              <View style={[card, { marginTop: theme.space.sm }]}>
                {storage.fridge.length > 0 && (
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: theme.space.md, minHeight: 44, paddingHorizontal: theme.space.lg }}>
                    <Icon name="fridge" size={17} color={theme.color.inkSecondary} />
                    <Text style={[theme.text.body, { flex: 1, color: theme.color.ink }]}>Frigo</Text>
                    <Text style={[theme.text.body, { color: theme.color.inkSecondary }]}>{span(storage.fridge)}</Text>
                  </View>
                )}
                {storage.freezer.length > 0 && (
                  <View
                    style={{
                      flexDirection: 'row',
                      alignItems: 'center',
                      gap: theme.space.md,
                      minHeight: 44,
                      paddingRight: theme.space.lg,
                      marginLeft: theme.space.lg,
                      borderTopWidth: storage.fridge.length > 0 ? StyleSheet.hairlineWidth : 0,
                      borderTopColor: theme.color.line,
                    }}
                  >
                    <Icon name="snowflake" size={17} color={theme.color.inkSecondary} />
                    <Text style={[theme.text.body, { flex: 1, color: theme.color.ink }]}>Congélateur</Text>
                    <Text style={[theme.text.body, { color: theme.color.inkSecondary }]}>{`${span(storage.freezer)}, sortir la veille`}</Text>
                  </View>
                )}
              </View>
              <Text style={[theme.text.caption, { color: theme.color.inkSecondary, paddingHorizontal: theme.space.lg }]}>
                {`Au frigo 3 jours, le reste au congélateur.${
                  request !== null && draft.boxes.length < request.slots.length
                    ? ` ${request.slots.length - draft.boxes.length} repas restent libres.`
                    : ''
                }`}
              </Text>
            </View>
          </>
        )}
      </ScrollView>

      {(setup || status === 'ready') && (
        <BottomBar>
          {setup ? (
            <Button
              label={status === 'error' && request !== null ? 'Réessayer' : 'Choisir ma semaine'}
              onPress={() => (status === 'error' && request !== null ? void again() : router.replace('/week'))}
            />
          ) : (
            <>
              <Button
                label="Prévoir les boîtes et les courses"
                loading={saving}
                onPress={() => {
                  setSaving(true);
                  void confirm().then((saved) => {
                    setSaving(false);
                    if (saved !== null) router.replace('/batch/session');
                  });
                }}
              />
              <View style={{ flexDirection: 'row', justifyContent: 'center', gap: theme.space.xxl }}>
                <Tap onPress={() => void again()} accessibilityLabel="Autre proposition" style={{ minHeight: 44, justifyContent: 'center' }}>
                  <Text style={[theme.text.label, { color: theme.color.accentText }]}>Autre proposition</Text>
                </Tap>
                <Tap
                  onPress={() => {
                    void discard();
                    router.replace('/week');
                  }}
                  accessibilityLabel="Recommencer avec d'autres choix"
                  style={{ minHeight: 44, justifyContent: 'center' }}
                >
                  <Text style={[theme.text.label, { color: theme.color.inkSecondary }]}>Recommencer</Text>
                </Tap>
              </View>
            </>
          )}
        </BottomBar>
      )}
    </View>
  );
}
