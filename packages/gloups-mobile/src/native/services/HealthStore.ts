// Apple Health. Garmin, Fitbit, Withings and Oura write there too, so this one
// store covers them. Android has none yet: there, it is never available.
import * as Native from "@effect/ui-native/Native";
import { dayKey, dayWindow } from "@gloups/domain/rules/calendar";
import * as Arr from "effect/Array";
import * as Clock from "effect/Clock";
import * as Context from "effect/Context";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Num from "effect/Number";
import * as Order from "effect/Order";
import * as Queue from "effect/Queue";
import * as Stream from "effect/Stream";
import * as Str from "effect/String";

import { type Calls, type NativeError, turbo } from "./Module.ts";

/** A calendar day of the phone's, and what was moved in it. */
export interface DailyActivity {
  readonly date: string;
  readonly activeKcal: number;
  readonly steps: number;
}

export interface WeightReading {
  /** In whole milliseconds. */
  readonly at: number;
  readonly kg: number;
}

/** Each part is null when Health was never told it, or does not say. */
export interface HealthBody {
  readonly sex: "male" | "female" | null;
  readonly birthYear: number | null;
  readonly heightCm: number | null;
  readonly weightKg: number | null;
}

export interface MealExport {
  /** Kept beside what is written, so writing a meal again replaces it. */
  readonly id: string;
  /** In whole milliseconds. */
  readonly eatenAt: number;
  readonly kcal: number;
  readonly proteinG: number;
  readonly carbG: number;
  readonly fatG: number;
}

export class HealthStore extends Context.Service<
  HealthStore,
  {
    readonly isAvailable: Effect.Effect<boolean>;
    /**
     * Shows Health's own sheet. True once it was answered: Health never says
     * what was refused, and a refused part then reads as empty.
     */
    readonly requestPermissions: Effect.Effect<boolean, NativeError>;
    /** The days with any movement, oldest first, as Health itself totals them. */
    readonly readActivity: (
      since: number
    ) => Effect.Effect<readonly DailyActivity[], NativeError>;
    /** The last weigh-in of each day, oldest first. */
    readonly readWeights: (
      since: number
    ) => Effect.Effect<readonly WeightReading[], NativeError>;
    readonly readBody: Effect.Effect<HealthBody>;
    /**
     * Tells when Health learns of a movement, once per change, for as long as
     * it is listened to. It says nothing of having been set up.
     */
    readonly activityChanges: Stream.Stream<void, NativeError>;
    /** Replaces what the meal wrote before. */
    readonly writeMeal: (meal: MealExport) => Effect.Effect<void, NativeError>;
    readonly writeWeight: (
      reading: WeightReading
    ) => Effect.Effect<void, NativeError>;
    readonly forgetMeal: (id: string) => Effect.Effect<void, NativeError>;
    /** Removes every meal Gloups wrote, for an account being erased. */
    readonly forgetAllMeals: Effect.Effect<void, NativeError>;
  }
>()("@gloups/mobile/native/services/HealthStore") {}

const ENERGY = "HKQuantityTypeIdentifierActiveEnergyBurned";
const STEPS = "HKQuantityTypeIdentifierStepCount";
const WEIGHT = "HKQuantityTypeIdentifierBodyMass";
const HEIGHT = "HKQuantityTypeIdentifierHeight";

const READ = [
  ENERGY,
  WEIGHT,
  STEPS,
  HEIGHT,
  "HKCharacteristicTypeIdentifierBiologicalSex",
  "HKCharacteristicTypeIdentifierDateOfBirth",
] as const;

const MEAL_TYPES = [
  "HKQuantityTypeIdentifierDietaryEnergyConsumed",
  "HKQuantityTypeIdentifierDietaryProtein",
  "HKQuantityTypeIdentifierDietaryCarbohydrates",
  "HKQuantityTypeIdentifierDietaryFatTotal",
] as const;

/** Beside each sample a meal writes, so the meal can find its own again. */
const MEAL_KEY = "app.gloups.health.meal";

interface Sample {
  readonly quantity: number;
  readonly startDate: Date;
}

interface Core {
  readonly isHealthDataAvailable: () => boolean;
  readonly requestAuthorization: (types: {
    readonly toRead: readonly string[];
    readonly toShare: readonly string[];
  }) => Promise<boolean>;
  readonly subscribeToObserverQuery: (
    type: string,
    onChange: () => void
  ) => string;
  readonly unsubscribeQuery: (id: string) => boolean;
  readonly deleteObjects: (
    type: string,
    filter: {
      readonly metadata: {
        readonly withMetadataKey: string;
        /** 4 is "equal to". Without a value, any will do. */
        readonly operatorType?: 4;
        readonly value?: string;
      };
    }
  ) => Promise<number>;
}

interface Quantities {
  readonly saveQuantitySample: (
    type: string,
    unit: string,
    value: number,
    start: Date,
    end: Date,
    metadata?: Readonly<Record<string, string>>
  ) => Promise<unknown>;
  readonly queryQuantitySamples: (
    type: string,
    options: {
      readonly ascending?: true;
      readonly filter?: {
        readonly date: { readonly startDate: Date; readonly endDate: Date };
      };
      readonly limit: number;
      readonly unit: string;
    }
  ) => Promise<readonly Sample[]>;
  readonly queryStatisticsCollectionForQuantity: (
    type: string,
    statistics: readonly ["cumulativeSum"],
    anchor: Date,
    interval: { readonly day: 1 },
    options: {
      readonly filter: {
        readonly date: { readonly startDate: Date; readonly endDate: Date };
      };
      readonly unit: string;
    }
  ) => Promise<
    readonly {
      readonly startDate?: Date;
      readonly sumQuantity?: { readonly quantity: number };
    }[]
  >;
}

interface Characteristics {
  /** 1 is female and 2 male. */
  readonly getBiologicalSexAsync: () => Promise<number>;
  readonly getDateOfBirthAsync: () => Promise<Date | undefined>;
}

/** The library's native objects, which Nitro makes by name. */
interface HealthModules {
  readonly CoreModule: Core;
  readonly QuantityTypeModule: Quantities;
  readonly CharacteristicTypeModule: Characteristics;
}

interface Nitro {
  readonly createHybridObject: <Name extends keyof HealthModules>(
    name: Name
  ) => HealthModules[Name];
}

const nitro = turbo<{ readonly install: () => string | undefined }>(
  "NitroModules"
);

/** Nitro puts itself on `globalThis`, once, when it is asked to. */
const installed = (): Nitro | undefined =>
  (globalThis as { readonly NitroModulesProxy?: unknown }).NitroModulesProxy as
    | Nitro
    | undefined;

/**
 * Each object is made once and kept: Nitro makes another each time it is asked,
 * and only the one that started a query can stop it.
 */
const health = <Name extends keyof HealthModules>(
  name: Name
): Calls<HealthModules[Name]> => {
  let made: HealthModules[Name] | undefined;

  return (method, use) =>
    nitro(method, (native) => {
      if (installed() === undefined) {
        native.install();
      }

      made ??= (installed() as Nitro).createHybridObject(name);

      return use(made);
    });
};

const core = health("CoreModule");
const quantities = health("QuantityTypeModule");
const characteristics = health("CharacteristicTypeModule");

const dateOf = (at: number): Date =>
  DateTime.toDateUtc(DateTime.makeUnsafe(at));

/** Health cuts its days where the phone is, and so does the app that reads it. */
const phoneZone = Effect.sync(
  () => new Intl.DateTimeFormat().resolvedOptions().timeZone
);

const isAvailable = Effect.flatMap(Native.Device, ({ os }) =>
  os === "ios"
    ? Effect.orElseSucceed(
        core("isAvailable", (native) => native.isHealthDataAvailable()),
        () => false
      )
    : Effect.succeed(false)
);

/**
 * Each day's total, as the Health app shows it. Health keeps what a watch and a
 * phone each measured and settles their overlaps: adding up samples cannot.
 */
const totalByDay = Effect.fnUntraced(function* (
  type: string,
  unit: string,
  since: number
) {
  const zone = yield* phoneZone;
  const now = yield* Clock.currentTimeMillis;
  // From midnight, so the first day is whole.
  const start = dateOf(dayWindow(dayKey(since, zone), zone).start);

  const days = yield* quantities("readActivity", (native) =>
    native.queryStatisticsCollectionForQuantity(
      type,
      ["cumulativeSum"],
      start,
      { day: 1 },
      { filter: { date: { startDate: start, endDate: dateOf(now) } }, unit }
    )
  );

  return new Map(
    Arr.flatMap(days, ({ startDate, sumQuantity }) =>
      startDate === undefined || sumQuantity === undefined
        ? []
        : [
            [
              dayKey(startDate.getTime(), zone),
              Math.round(sumQuantity.quantity),
            ] as const,
          ]
    )
  );
});

const readActivity = Effect.fnUntraced(function* (since: number) {
  const { energy, steps } = yield* Effect.all(
    {
      energy: totalByDay(ENERGY, "kcal", since),
      steps: totalByDay(STEPS, "count", since),
    },
    { concurrency: 2 }
  );

  return Arr.filter(
    Arr.map(
      Arr.sort(new Set([...energy.keys(), ...steps.keys()]), Order.String),
      (date): DailyActivity => ({
        date,
        activeKcal: energy.get(date) ?? 0,
        steps: steps.get(date) ?? 0,
      })
    ),
    ({ activeKcal, steps: walked }) => activeKcal > 0 || walked > 0
  );
});

const readWeights = Effect.fnUntraced(function* (since: number) {
  const zone = yield* phoneZone;
  const now = yield* Clock.currentTimeMillis;

  const samples = yield* quantities("readWeights", (native) =>
    native.queryQuantitySamples(WEIGHT, {
      ascending: true,
      filter: { date: { startDate: dateOf(since), endDate: dateOf(now) } },
      // All of them.
      limit: -1,
      unit: "kg",
    })
  );

  // Oldest first, so what a day keeps is its last.
  const byDay = new Map(
    Arr.map(samples, ({ quantity, startDate }) => {
      const at = startDate.getTime();

      return [dayKey(at, zone), { at, kg: Num.round(quantity, 1) }] as const;
    })
  );

  return [...byDay.values()];
});

const latest = (type: string, unit: string, decimals: number) =>
  Effect.map(
    quantities("readBody", (native) =>
      native.queryQuantitySamples(type, { limit: 1, unit })
    ),
    ([sample]) =>
      sample === undefined ? null : Num.round(sample.quantity, decimals)
  );

const sex = characteristics("readBody", (native) =>
  native.getBiologicalSexAsync()
).pipe(
  Effect.map((code): HealthBody["sex"] => {
    if (code === 2) {
      return "male";
    }

    return code === 1 ? "female" : null;
  })
);

const birthYear = Effect.gen(function* () {
  const zone = yield* phoneZone;
  const birth = yield* characteristics("readBody", (native) =>
    native.getDateOfBirthAsync()
  );

  return birth === undefined
    ? null
    : Number(Str.slice(dayKey(birth.getTime(), zone), 0, 4));
});

/** One that is refused must not hide the others. */
const orNull = <A>(part: Effect.Effect<A | null, NativeError>) =>
  Effect.orElseSucceed(part, () => null);

const readBody = Effect.all(
  {
    sex: orNull(sex),
    birthYear: orNull(birthYear),
    heightCm: orNull(latest(HEIGHT, "cm", 0)),
    weightKg: orNull(latest(WEIGHT, "kg", 1)),
  },
  { concurrency: "unbounded" }
);

const activityChanges = Stream.callback<void, NativeError>((changes) =>
  Effect.acquireRelease(
    core("watch", (native) => {
      // HealthKit calls once as the query is set up, with nothing new.
      let isSetUp = false;

      return native.subscribeToObserverQuery(ENERGY, () => {
        if (isSetUp) {
          Queue.offerUnsafe(changes, undefined);
        }

        isSetUp = true;
      });
    }),
    (id) =>
      Effect.ignore(core("unwatch", (native) => native.unsubscribeQuery(id)))
  )
);

/** Removes a meal's samples, or every meal's when there is no id. */
const forget = (id?: string) =>
  Effect.forEach(
    MEAL_TYPES,
    (type) =>
      core("forget", (native) =>
        native.deleteObjects(type, {
          metadata:
            id === undefined
              ? { withMetadataKey: MEAL_KEY }
              : { withMetadataKey: MEAL_KEY, operatorType: 4, value: id },
        })
      ),
    { concurrency: 1, discard: true }
  );

const writeMeal = Effect.fnUntraced(function* (meal: MealExport) {
  yield* forget(meal.id);

  const at = dateOf(meal.eatenAt);
  const values = [meal.kcal, meal.proteinG, meal.carbG, meal.fatG];

  yield* Effect.forEach(
    Arr.filter(Arr.zip(MEAL_TYPES, values), ([, value]) => value > 0),
    ([type, value]) =>
      quantities("writeMeal", (native) =>
        native.saveQuantitySample(
          type,
          type === MEAL_TYPES[0] ? "kcal" : "g",
          value,
          at,
          at,
          { [MEAL_KEY]: meal.id }
        )
      ),
    { concurrency: 1, discard: true }
  );
});

export const layer = Layer.succeed(
  HealthStore,
  HealthStore.of({
    isAvailable,
    requestPermissions: core("request", (native) =>
      native.requestAuthorization({
        toRead: READ,
        toShare: [...MEAL_TYPES, WEIGHT],
      })
    ),
    readActivity,
    readWeights,
    readBody,
    activityChanges,
    writeMeal,
    writeWeight: ({ at, kg }) =>
      Effect.asVoid(
        quantities("writeWeight", (native) =>
          native.saveQuantitySample(WEIGHT, "kg", kg, dateOf(at), dateOf(at))
        )
      ),
    forgetMeal: forget,
    forgetAllMeals: forget(),
  })
);

/** What a test's Health holds. */
export interface TestHealth {
  /** Whether this phone has Health at all. */
  readonly available?: boolean;
  readonly activity?: readonly DailyActivity[];
  readonly weights?: WeightReading[];
  readonly body?: HealthBody;
  readonly meals?: Map<string, MealExport>;
  readonly changes?: Stream.Stream<void>;
}

export const layerTest = ({
  available = true,
  activity = [],
  weights = [],
  body = { sex: null, birthYear: null, heightCm: null, weightKg: null },
  meals = new Map(),
  changes = Stream.empty,
}: TestHealth = {}): Layer.Layer<HealthStore> =>
  Layer.succeed(
    HealthStore,
    HealthStore.of({
      isAvailable: Effect.succeed(available),
      requestPermissions: Effect.succeed(available),
      readActivity: () => Effect.succeed(activity),
      readWeights: (since) =>
        Effect.sync(() => Arr.filter(weights, ({ at }) => at >= since)),
      readBody: Effect.succeed(body),
      activityChanges: changes,
      writeMeal: (meal) => Effect.sync(() => void meals.set(meal.id, meal)),
      writeWeight: (reading) => Effect.sync(() => void weights.push(reading)),
      forgetMeal: (id) => Effect.sync(() => void meals.delete(id)),
      forgetAllMeals: Effect.sync(() => meals.clear()),
    })
  );
