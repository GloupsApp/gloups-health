import { randomUUID } from 'node:crypto';
import {
  pgTable,
  pgEnum,
  text,
  timestamp,
  date,
  jsonb,
  integer,
  doublePrecision,
  boolean,
  index,
  uniqueIndex,
  foreignKey,
  primaryKey,
} from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';

export const tier = pgEnum('Tier', ['FREE', 'PAID']);
export const sex = pgEnum('Sex', ['MALE', 'FEMALE']);
export const activityLevel = pgEnum('ActivityLevel', ['SEDENTARY', 'LIGHT', 'MODERATE', 'ACTIVE', 'ATHLETE']);
export const goal = pgEnum('Goal', ['LOSE', 'MAINTAIN', 'GAIN']);
export const mealType = pgEnum('MealType', ['BREAKFAST', 'LUNCH', 'DINNER', 'SNACK']);
export const mealSource = pgEnum('MealSource', ['PHOTO', 'VOICE', 'TEXT', 'BARCODE', 'MANUAL']);
export const mealStatus = pgEnum('MealStatus', ['PENDING', 'ANALYZED', 'FAILED']);
export const dataSource = pgEnum('DataSource', ['MANUAL', 'HEALTH']);
export const favoriteKind = pgEnum('FavoriteKind', ['MEAL', 'FOOD']);

export const activityDay = pgTable(
  'ActivityDay',
  {
    userId: text().notNull(),
    date: date({ mode: 'date' }).notNull(),
    activeKcal: integer().default(0).notNull(),
    steps: integer().default(0).notNull(),
    source: dataSource().default('HEALTH').notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.userId, table.date], name: 'ActivityDay_pkey' }),
    foreignKey({
      columns: [table.userId],
      foreignColumns: [user.id],
      name: 'ActivityDay_userId_fkey',
    })
      .onUpdate('cascade')
      .onDelete('cascade'),
  ],
);

export const additive = pgTable('Additive', {
  code: text().primaryKey(),
  name: text().notNull(),
  risk: text().notNull(),
  adi: text(),
  sourceUrl: text(),
  fetchedAt: timestamp({ precision: 3 })
    .default(sql`CURRENT_TIMESTAMP`)
    .notNull(),
});

export const aiCredential = pgTable('AiCredential', {
  id: text().default('singleton').primaryKey(),
  accessToken: text().notNull(),
  refreshToken: text().notNull(),
  expiresAt: timestamp({ precision: 3 }).notNull(),
  updatedAt: timestamp({ precision: 3 })
    .notNull()
    .$onUpdateFn(() => new Date()),
});

export const aiSpend = pgTable(
  'AiSpend',
  {
    id: text().primaryKey().$defaultFn(randomUUID),
    userId: text(),
    purpose: text().notNull(),
    model: text().notNull(),
    costUsd: doublePrecision().notNull(),
    inputTokens: integer().default(0).notNull(),
    outputTokens: integer().default(0).notNull(),
    cachedTokens: integer().default(0).notNull(),
    durationMs: integer().default(0).notNull(),
    createdAt: timestamp({ precision: 3 })
      .default(sql`CURRENT_TIMESTAMP`)
      .notNull(),
  },
  (table) => [
    index('AiSpend_createdAt_idx').on(table.createdAt),
    index('AiSpend_purpose_createdAt_idx').on(table.purpose, table.createdAt),
    index('AiSpend_userId_createdAt_idx').on(table.userId, table.createdAt),
  ],
);

export const analysisCache = pgTable('AnalysisCache', {
  hash: text().primaryKey(),
  result: jsonb().notNull(),
  model: text().notNull(),
  hits: integer().default(0).notNull(),
  createdAt: timestamp({ precision: 3 })
    .default(sql`CURRENT_TIMESTAMP`)
    .notNull(),
});

export const batchCook = pgTable(
  'BatchCook',
  {
    id: text().primaryKey().$defaultFn(randomUUID),
    userId: text().notNull(),
    cookDate: date({ mode: 'date' }).notNull(),
    minutes: integer().notNull(),
    plan: jsonb().notNull(),
    boxes: jsonb().notNull(),
    confirmed: boolean().default(false).notNull(),
    createdAt: timestamp({ precision: 3 })
      .default(sql`CURRENT_TIMESTAMP`)
      .notNull(),
    people: integer().default(1).notNull(),
    slots: jsonb().default([]).notNull(),
    inBox: boolean().default(false).notNull(),
  },
  (table) => [
    foreignKey({
      columns: [table.userId],
      foreignColumns: [user.id],
      name: 'BatchCook_userId_fkey',
    })
      .onUpdate('cascade')
      .onDelete('cascade'),
    index('BatchCook_userId_cookDate_idx').on(table.userId, table.cookDate),
  ],
);

export const budgetAdjustment = pgTable(
  'BudgetAdjustment',
  {
    id: text().primaryKey().$defaultFn(randomUUID),
    userId: text().notNull(),
    createdAt: timestamp({ precision: 3 })
      .default(sql`CURRENT_TIMESTAMP`)
      .notNull(),
    deltaKcal: integer().notNull(),
    budgetKcal: integer().notNull(),
    observedKgPerWeek: doublePrecision().notNull(),
    askedKgPerWeek: doublePrecision().notNull(),
    daysLogged: integer().notNull(),
    weighIns: integer().notNull(),
    acknowledgedAt: timestamp({ precision: 3 }),
    undoneAt: timestamp({ precision: 3 }),
    hungryDays: integer().default(0).notNull(),
    verdict: text().default('adjusted').notNull(),
  },
  (table) => [
    foreignKey({
      columns: [table.userId],
      foreignColumns: [user.id],
      name: 'BudgetAdjustment_userId_fkey',
    })
      .onUpdate('cascade')
      .onDelete('cascade'),
    index('BudgetAdjustment_userId_createdAt_idx').on(table.userId, table.createdAt),
  ],
);

export const catalogEntry = pgTable(
  'CatalogEntry',
  {
    barcode: text().primaryKey(),
    name: text().notNull(),
    brand: text(),
    kcal: doublePrecision().notNull(),
    protein: doublePrecision(),
    carb: doublePrecision(),
    fat: doublePrecision(),
    fiber: doublePrecision(),
    sugars: doublePrecision(),
    satFat: doublePrecision(),
    salt: doublePrecision(),
    grade: text(),
    nova: integer(),
    additives: text(),
    allergens: text(),
    organic: boolean().default(false).notNull(),
    servingG: doublePrecision(),
    packageG: doublePrecision(),
    imageUrl: text(),
    scans: integer(),
    canonicalId: text(),
  },
  (table) => [
    index('CatalogEntry_canonicalId_idx').on(table.canonicalId),
    index('CatalogEntry_name_trgm').using('gin', sql`lower(name) gin_trgm_ops`),
  ],
);

export const coachLever = pgTable(
  'CoachLever',
  {
    id: text().primaryKey().$defaultFn(randomUUID),
    userId: text().notNull(),
    weekOf: text().notNull(),
    title: text().notNull(),
    kind: text().notNull(),
    target: doublePrecision().notNull(),
    createdAt: timestamp({ precision: 3 })
      .default(sql`CURRENT_TIMESTAMP`)
      .notNull(),
  },
  (table) => [
    foreignKey({
      columns: [table.userId],
      foreignColumns: [user.id],
      name: 'CoachLever_userId_fkey',
    })
      .onUpdate('cascade')
      .onDelete('cascade'),
    uniqueIndex('CoachLever_userId_weekOf_key').on(table.userId, table.weekOf),
  ],
);

export const coachMessage = pgTable(
  'CoachMessage',
  {
    id: text().primaryKey().$defaultFn(randomUUID),
    userId: text().notNull(),
    role: text().notNull(),
    content: text().notNull(),
    createdAt: timestamp({ precision: 3 })
      .default(sql`CURRENT_TIMESTAMP`)
      .notNull(),
    meals: jsonb(),
    plate: jsonb(),
  },
  (table) => [
    foreignKey({
      columns: [table.userId],
      foreignColumns: [user.id],
      name: 'CoachMessage_userId_fkey',
    })
      .onUpdate('cascade')
      .onDelete('cascade'),
    index('CoachMessage_userId_createdAt_idx').on(table.userId, table.createdAt),
  ],
);

export const correction = pgTable(
  'Correction',
  {
    id: text().primaryKey().$defaultFn(randomUUID),
    userId: text().notNull(),
    mealId: text(),
    text: text().notNull(),
    createdAt: timestamp({ precision: 3 })
      .default(sql`CURRENT_TIMESTAMP`)
      .notNull(),
  },
  (table) => [
    foreignKey({
      columns: [table.userId],
      foreignColumns: [user.id],
      name: 'Correction_userId_fkey',
    })
      .onUpdate('cascade')
      .onDelete('cascade'),
    index('Correction_userId_createdAt_idx').on(table.userId, table.createdAt),
  ],
);

export const fastedMoment = pgTable(
  'FastedMoment',
  {
    id: text().primaryKey().$defaultFn(randomUUID),
    userId: text().notNull(),
    date: date({ mode: 'date' }).notNull(),
    mealType: mealType().notNull(),
    createdAt: timestamp({ precision: 3 })
      .default(sql`CURRENT_TIMESTAMP`)
      .notNull(),
  },
  (table) => [
    foreignKey({
      columns: [table.userId],
      foreignColumns: [user.id],
      name: 'FastedMoment_userId_fkey',
    })
      .onUpdate('cascade')
      .onDelete('cascade'),
    uniqueIndex('FastedMoment_userId_date_mealType_key').on(table.userId, table.date, table.mealType),
  ],
);

export const favorite = pgTable(
  'Favorite',
  {
    id: text().primaryKey().$defaultFn(randomUUID),
    userId: text().notNull(),
    kind: favoriteKind().notNull(),
    title: text().notNull(),
    items: jsonb().notNull(),
    totalKcal: integer().notNull(),
    sourceMealId: text(),
    sourceItemId: text(),
    uses: integer().default(0).notNull(),
    createdAt: timestamp({ precision: 3 })
      .default(sql`CURRENT_TIMESTAMP`)
      .notNull(),
  },
  (table) => [
    foreignKey({
      columns: [table.userId],
      foreignColumns: [user.id],
      name: 'Favorite_userId_fkey',
    })
      .onUpdate('cascade')
      .onDelete('cascade'),
    index('Favorite_userId_kind_idx').on(table.userId, table.kind),
  ],
);

export const hungerDay = pgTable(
  'HungerDay',
  {
    id: text().primaryKey().$defaultFn(randomUUID),
    userId: text().notNull(),
    date: date({ mode: 'date' }).notNull(),
    level: integer().notNull(),
    createdAt: timestamp({ precision: 3 })
      .default(sql`CURRENT_TIMESTAMP`)
      .notNull(),
  },
  (table) => [
    foreignKey({
      columns: [table.userId],
      foreignColumns: [user.id],
      name: 'HungerDay_userId_fkey',
    })
      .onUpdate('cascade')
      .onDelete('cascade'),
    uniqueIndex('HungerDay_userId_date_key').on(table.userId, table.date),
  ],
);

export const meal = pgTable(
  'Meal',
  {
    id: text().primaryKey().$defaultFn(randomUUID),
    userId: text().notNull(),
    eatenAt: timestamp({ precision: 3 }).notNull(),
    mealType: mealType().notNull(),
    source: mealSource().notNull(),
    status: mealStatus().default('PENDING').notNull(),
    title: text().notNull(),
    totalKcal: integer().default(0).notNull(),
    kcalLow: integer().default(0).notNull(),
    kcalHigh: integer().default(0).notNull(),
    proteinG: doublePrecision().default(0).notNull(),
    carbG: doublePrecision().default(0).notNull(),
    fatG: doublePrecision().default(0).notNull(),
    createdAt: timestamp({ precision: 3 })
      .default(sql`CURRENT_TIMESTAMP`)
      .notNull(),
    fiberG: doublePrecision().default(0).notNull(),
    alcoholG: doublePrecision().default(0).notNull(),
    model: text(),
    scale: text(),
    scaleFactor: doublePrecision().default(1).notNull(),
    eatenShare: doublePrecision().default(1).notNull(),
    requestId: text(),
  },
  (table) => [
    foreignKey({
      columns: [table.userId],
      foreignColumns: [user.id],
      name: 'Meal_userId_fkey',
    })
      .onUpdate('cascade')
      .onDelete('cascade'),
    index('Meal_userId_eatenAt_idx').on(table.userId, table.eatenAt),
    uniqueIndex('Meal_userId_requestId_key').on(table.userId, table.requestId),
  ],
);

export const mealItem = pgTable(
  'MealItem',
  {
    id: text().primaryKey().$defaultFn(randomUUID),
    mealId: text().notNull(),
    name: text().notNull(),
    quantity: doublePrecision().notNull(),
    unit: text().notNull(),
    kcal: integer().notNull(),
    proteinG: doublePrecision().notNull(),
    carbG: doublePrecision().notNull(),
    fatG: doublePrecision().notNull(),
    confidence: doublePrecision().default(0.5).notNull(),
    position: integer().default(0).notNull(),
    fiberG: doublePrecision().default(0).notNull(),
    alternatives: jsonb(),
    alcoholG: doublePrecision().default(0).notNull(),
    grams: doublePrecision(),
    hidden: boolean().default(false).notNull(),
    photoId: text(),
  },
  (table) => [
    foreignKey({
      columns: [table.mealId],
      foreignColumns: [meal.id],
      name: 'MealItem_mealId_fkey',
    })
      .onUpdate('cascade')
      .onDelete('cascade'),
    foreignKey({
      columns: [table.photoId],
      foreignColumns: [mealPhoto.id],
      name: 'MealItem_photoId_fkey',
    })
      .onUpdate('cascade')
      .onDelete('set null'),
    index('MealItem_mealId_idx').on(table.mealId),
  ],
);

export const mealPhoto = pgTable(
  'MealPhoto',
  {
    id: text().primaryKey().$defaultFn(randomUUID),
    mealId: text().notNull(),
    key: text().notNull(),
    takenAt: timestamp({ precision: 3 })
      .default(sql`CURRENT_TIMESTAMP`)
      .notNull(),
    position: integer().default(0).notNull(),
  },
  (table) => [
    foreignKey({
      columns: [table.mealId],
      foreignColumns: [meal.id],
      name: 'MealPhoto_mealId_fkey',
    })
      .onUpdate('cascade')
      .onDelete('cascade'),
    index('MealPhoto_mealId_position_idx').on(table.mealId, table.position),
  ],
);

export const plannedMeal = pgTable(
  'PlannedMeal',
  {
    id: text().primaryKey().$defaultFn(randomUUID),
    userId: text().notNull(),
    date: date({ mode: 'date' }).notNull(),
    mealType: mealType().notNull(),
    title: text().notNull(),
    totalKcal: integer().default(0).notNull(),
    proteinG: doublePrecision().default(0).notNull(),
    carbG: doublePrecision().default(0).notNull(),
    fatG: doublePrecision().default(0).notNull(),
    fiberG: doublePrecision().default(0).notNull(),
    minutes: integer(),
    ingredients: jsonb().default([]).notNull(),
    doneMealId: text(),
    createdAt: timestamp({ precision: 3 })
      .default(sql`CURRENT_TIMESTAMP`)
      .notNull(),
    batchId: text(),
    note: text(),
    description: text(),
    steps: jsonb().default([]).notNull(),
  },
  (table) => [
    foreignKey({
      columns: [table.batchId],
      foreignColumns: [batchCook.id],
      name: 'PlannedMeal_batchId_fkey',
    })
      .onUpdate('cascade')
      .onDelete('set null'),
    foreignKey({
      columns: [table.userId],
      foreignColumns: [user.id],
      name: 'PlannedMeal_userId_fkey',
    })
      .onUpdate('cascade')
      .onDelete('cascade'),
    uniqueIndex('PlannedMeal_doneMealId_key').on(table.doneMealId),
    index('PlannedMeal_userId_date_idx').on(table.userId, table.date),
    uniqueIndex('PlannedMeal_userId_date_mealType_key').on(table.userId, table.date, table.mealType),
  ],
);

export const portionFix = pgTable(
  'PortionFix',
  {
    id: text().primaryKey().$defaultFn(randomUUID),
    userId: text().notNull(),
    source: mealSource().notNull(),
    name: text().notNull(),
    unit: text().notNull(),
    saidQuantity: doublePrecision().notNull(),
    realQuantity: doublePrecision().notNull(),
    saidKcal: integer().notNull(),
    realKcal: integer().notNull(),
    createdAt: timestamp({ precision: 3 })
      .default(sql`CURRENT_TIMESTAMP`)
      .notNull(),
  },
  (table) => [
    foreignKey({
      columns: [table.userId],
      foreignColumns: [user.id],
      name: 'PortionFix_userId_fkey',
    })
      .onUpdate('cascade')
      .onDelete('cascade'),
    index('PortionFix_userId_createdAt_idx').on(table.userId, table.createdAt),
  ],
);

export const product = pgTable('Product', {
  barcode: text().primaryKey(),
  name: text().notNull(),
  brand: text(),
  kcalPer100: doublePrecision().notNull(),
  proteinPer100: doublePrecision().notNull(),
  carbPer100: doublePrecision().notNull(),
  fatPer100: doublePrecision().notNull(),
  servingG: doublePrecision(),
  packageG: doublePrecision(),
  fetchedAt: timestamp({ precision: 3 })
    .default(sql`CURRENT_TIMESTAMP`)
    .notNull(),
  imageUrl: text(),
  fiberPer100: doublePrecision().default(0).notNull(),
  additives: text().array(),
  allergens: text().array(),
  ingredients: text(),
  novaGroup: integer(),
  nutriscoreGrade: text(),
  nutriscorePoints: integer(),
  organic: boolean().default(false).notNull(),
  saltPer100: doublePrecision(),
  satFatPer100: doublePrecision(),
  sugarsPer100: doublePrecision(),
  version: integer().default(0).notNull(),
  beverage: boolean().default(false).notNull(),
  categories: text().array(),
  macrosFilled: boolean().default(false).notNull(),
  alcoholPer100: doublePrecision().default(0).notNull(),
});

export const profile = pgTable(
  'Profile',
  {
    userId: text().primaryKey(),
    sex: sex().notNull(),
    birthYear: integer().notNull(),
    heightCm: integer().notNull(),
    weightKg: doublePrecision().notNull(),
    activityLevel: activityLevel().notNull(),
    goal: goal().notNull(),
    rateKgPerWeek: doublePrecision().notNull(),
    updatedAt: timestamp({ precision: 3 })
      .notNull()
      .$onUpdateFn(() => new Date()),
    targetWeightKg: doublePrecision(),
    timeZone: text().default('Europe/Paris').notNull(),
    expecting: boolean().default(false).notNull(),
    skippedMoments: mealType()
      .array()
      .default(sql`ARRAY[]::"MealType"[]`),
  },
  (table) => [
    foreignKey({
      columns: [table.userId],
      foreignColumns: [user.id],
      name: 'Profile_userId_fkey',
    })
      .onUpdate('cascade')
      .onDelete('cascade'),
  ],
);

export const refreshToken = pgTable(
  'RefreshToken',
  {
    id: text().primaryKey().$defaultFn(randomUUID),
    userId: text().notNull(),
    tokenHash: text().notNull(),
    expiresAt: timestamp({ precision: 3 }).notNull(),
    revokedAt: timestamp({ precision: 3 }),
    createdAt: timestamp({ precision: 3 })
      .default(sql`CURRENT_TIMESTAMP`)
      .notNull(),
  },
  (table) => [
    foreignKey({
      columns: [table.userId],
      foreignColumns: [user.id],
      name: 'RefreshToken_userId_fkey',
    })
      .onUpdate('cascade')
      .onDelete('cascade'),
    uniqueIndex('RefreshToken_tokenHash_key').on(table.tokenHash),
    index('RefreshToken_userId_idx').on(table.userId),
  ],
);

export const shoppingItem = pgTable(
  'ShoppingItem',
  {
    id: text().primaryKey().$defaultFn(randomUUID),
    userId: text().notNull(),
    name: text().notNull(),
    quantity: text(),
    checked: boolean().default(false).notNull(),
    plannedMealId: text(),
    createdAt: timestamp({ precision: 3 })
      .default(sql`CURRENT_TIMESTAMP`)
      .notNull(),
    batchId: text(),
    usedFor: text(),
    alternative: text(),
  },
  (table) => [
    foreignKey({
      columns: [table.batchId],
      foreignColumns: [batchCook.id],
      name: 'ShoppingItem_batchId_fkey',
    })
      .onUpdate('cascade')
      .onDelete('set null'),
    foreignKey({
      columns: [table.plannedMealId],
      foreignColumns: [plannedMeal.id],
      name: 'ShoppingItem_plannedMealId_fkey',
    })
      .onUpdate('cascade')
      .onDelete('set null'),
    foreignKey({
      columns: [table.userId],
      foreignColumns: [user.id],
      name: 'ShoppingItem_userId_fkey',
    })
      .onUpdate('cascade')
      .onDelete('cascade'),
    index('ShoppingItem_userId_checked_idx').on(table.userId, table.checked),
  ],
);

export const subscription = pgTable('Subscription', {
  userId: text().primaryKey(),
  provider: text().notNull(),
  status: text().notNull(),
  expiresAt: timestamp({ precision: 3 }),
  updatedAt: timestamp({ precision: 3 })
    .notNull()
    .$onUpdateFn(() => new Date()),
});

export const user = pgTable(
  'User',
  {
    id: text().primaryKey().$defaultFn(randomUUID),
    installationId: text().notNull(),
    appleSub: text(),
    googleSub: text(),
    tier: tier().default('FREE').notNull(),
    quotaDate: date({ mode: 'date' }),
    quotaUsed: integer().default(0).notNull(),
    createdAt: timestamp({ precision: 3 })
      .default(sql`CURRENT_TIMESTAMP`)
      .notNull(),
    coachUsed: integer().default(0).notNull(),
    coachWeek: date({ mode: 'date' }),
    budgetAdjustKcal: integer().default(0).notNull(),
    reviewAfter: timestamp({ precision: 3 }),
    equipment: text()
      .array()
      .default(sql`ARRAY['oven'::text, 'hob'::text, 'microwave'::text]`),
    household: integer().default(1).notNull(),
    diet: text().default('omnivore').notNull(),
    allergies: text()
      .array()
      .default(sql`ARRAY[]::text[]`),
    dislikes: text().default('').notNull(),
    pantry: text()
      .array()
      .default(sql`ARRAY[]::text[]`),
    cookingLevel: text().default('easy').notNull(),
    novelty: boolean().default(false).notNull(),
    recoveryCodeAt: timestamp({ precision: 3 }),
    recoveryCodeHash: text(),
  },
  (table) => [
    uniqueIndex('User_appleSub_key').on(table.appleSub),
    uniqueIndex('User_googleSub_key').on(table.googleSub),
    uniqueIndex('User_installationId_key').on(table.installationId),
    uniqueIndex('User_recoveryCodeHash_key').on(table.recoveryCodeHash),
  ],
);

export const weightEntry = pgTable(
  'WeightEntry',
  {
    id: text().primaryKey().$defaultFn(randomUUID),
    userId: text().notNull(),
    measuredAt: timestamp({ precision: 3 }).notNull(),
    kg: doublePrecision().notNull(),
    source: dataSource().default('MANUAL').notNull(),
  },
  (table) => [
    foreignKey({
      columns: [table.userId],
      foreignColumns: [user.id],
      name: 'WeightEntry_userId_fkey',
    })
      .onUpdate('cascade')
      .onDelete('cascade'),
    uniqueIndex('WeightEntry_userId_measuredAt_key').on(table.userId, table.measuredAt),
  ],
);

export const weightTombstone = pgTable(
  'WeightTombstone',
  {
    userId: text().notNull(),
    measuredAt: timestamp({ precision: 3 }).notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.userId, table.measuredAt], name: 'WeightTombstone_pkey' }),
    foreignKey({
      columns: [table.userId],
      foreignColumns: [user.id],
      name: 'WeightTombstone_userId_fkey',
    })
      .onUpdate('cascade')
      .onDelete('cascade'),
  ],
);
