import {
  pgTable,
  pgEnum,
  text,
  timestamp,
  date,
  jsonb,
  integer,
  doublePrecision,
  bigint,
  boolean,
  index,
  uniqueIndex,
  foreignKey,
  primaryKey,
} from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';
import { DateTime } from 'effect';
import { SecureRandom } from 'effect/crypto';

export const tier = pgEnum('tier', ['free', 'paid']);
export const sex = pgEnum('sex', ['male', 'female']);
export const activityLevel = pgEnum('activity_level', ['sedentary', 'light', 'moderate', 'active', 'athlete']);
export const goal = pgEnum('goal', ['lose', 'maintain', 'gain']);
export const mealType = pgEnum('meal_type', ['breakfast', 'lunch', 'dinner', 'snack']);
export const mealSource = pgEnum('meal_source', ['photo', 'voice', 'text', 'barcode', 'manual']);
export const mealStatus = pgEnum('meal_status', ['pending', 'analyzed', 'failed']);
export const dataSource = pgEnum('data_source', ['manual', 'health']);
export const favoriteKind = pgEnum('favorite_kind', ['meal', 'food']);

/**
 * One way into an account: a password, or an Apple or Google identity. Written
 * by Better Auth; the provider's own tokens are not kept.
 */
export const account = pgTable(
  'account',
  {
    id: text().primaryKey(),
    userId: text('user_id').notNull(),
    providerId: text('provider_id').notNull(),
    accountId: text('account_id').notNull(),
    password: text(),
    accessToken: text('access_token'),
    refreshToken: text('refresh_token'),
    idToken: text('id_token'),
    accessTokenExpiresAt: timestamp('access_token_expires_at', { precision: 3 }),
    refreshTokenExpiresAt: timestamp('refresh_token_expires_at', { precision: 3 }),
    scope: text(),
    createdAt: timestamp('created_at', { precision: 3 })
      .default(sql`CURRENT_TIMESTAMP`)
      .notNull(),
    updatedAt: timestamp('updated_at', { precision: 3 })
      .default(sql`CURRENT_TIMESTAMP`)
      .notNull(),
  },
  (table) => [
    foreignKey({
      columns: [table.userId],
      foreignColumns: [user.id],
      name: 'account_user_id_fkey',
    })
      .onUpdate('cascade')
      .onDelete('cascade'),
    uniqueIndex('account_provider_id_account_id_key').on(table.providerId, table.accountId),
    index('account_user_id_idx').on(table.userId),
  ],
);

export const activityDay = pgTable(
  'activity_day',
  {
    userId: text('user_id').notNull(),
    date: date({ mode: 'date' }).notNull(),
    activeKcal: integer('active_kcal').default(0).notNull(),
    steps: integer().default(0).notNull(),
    source: dataSource().default('health').notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.userId, table.date], name: 'activity_day_pkey' }),
    foreignKey({
      columns: [table.userId],
      foreignColumns: [user.id],
      name: 'activity_day_user_id_fkey',
    })
      .onUpdate('cascade')
      .onDelete('cascade'),
  ],
);

export const additive = pgTable('additive', {
  code: text().primaryKey(),
  name: text().notNull(),
  risk: text().notNull(),
  adi: text(),
  sourceUrl: text('source_url'),
  fetchedAt: timestamp('fetched_at', { precision: 3 })
    .default(sql`CURRENT_TIMESTAMP`)
    .notNull(),
});

export const aiSpend = pgTable(
  'ai_spend',
  {
    id: text().primaryKey().$defaultFn(() => SecureRandom.uuidV4Unsafe()),
    userId: text('user_id'),
    purpose: text().notNull(),
    model: text().notNull(),
    costUsd: doublePrecision('cost_usd').notNull(),
    inputTokens: integer('input_tokens').default(0).notNull(),
    outputTokens: integer('output_tokens').default(0).notNull(),
    cachedTokens: integer('cached_tokens').default(0).notNull(),
    durationMs: integer('duration_ms').default(0).notNull(),
    createdAt: timestamp('created_at', { precision: 3 })
      .default(sql`CURRENT_TIMESTAMP`)
      .notNull(),
  },
  (table) => [
    index('ai_spend_created_at_idx').on(table.createdAt),
    index('ai_spend_purpose_created_at_idx').on(table.purpose, table.createdAt),
    index('ai_spend_user_id_created_at_idx').on(table.userId, table.createdAt),
    // What the house spent stays counted once the account is gone, with nobody's name on it.
    foreignKey({
      columns: [table.userId],
      foreignColumns: [user.id],
      name: 'ai_spend_user_id_fkey',
    })
      .onUpdate('cascade')
      .onDelete('set null'),
  ],
);

export const analysisCache = pgTable('analysis_cache', {
  hash: text().primaryKey(),
  result: jsonb().notNull(),
  model: text().notNull(),
  hits: integer().default(0).notNull(),
  createdAt: timestamp('created_at', { precision: 3 })
    .default(sql`CURRENT_TIMESTAMP`)
    .notNull(),
});

export const batchCook = pgTable(
  'batch_cook',
  {
    id: text().primaryKey().$defaultFn(() => SecureRandom.uuidV4Unsafe()),
    userId: text('user_id').notNull(),
    cookDate: date('cook_date', { mode: 'date' }).notNull(),
    minutes: integer().notNull(),
    plan: jsonb().notNull(),
    boxes: jsonb().notNull(),
    confirmed: boolean().default(false).notNull(),
    createdAt: timestamp('created_at', { precision: 3 })
      .default(sql`CURRENT_TIMESTAMP`)
      .notNull(),
    people: integer().default(1).notNull(),
    slots: jsonb().default([]).notNull(),
    inBox: boolean('in_box').default(false).notNull(),
  },
  (table) => [
    foreignKey({
      columns: [table.userId],
      foreignColumns: [user.id],
      name: 'batch_cook_user_id_fkey',
    })
      .onUpdate('cascade')
      .onDelete('cascade'),
    index('batch_cook_user_id_cook_date_idx').on(table.userId, table.cookDate),
  ],
);

export const budgetAdjustment = pgTable(
  'budget_adjustment',
  {
    id: text().primaryKey().$defaultFn(() => SecureRandom.uuidV4Unsafe()),
    userId: text('user_id').notNull(),
    createdAt: timestamp('created_at', { precision: 3 })
      .default(sql`CURRENT_TIMESTAMP`)
      .notNull(),
    deltaKcal: integer('delta_kcal').notNull(),
    budgetKcal: integer('budget_kcal').notNull(),
    observedKgPerWeek: doublePrecision('observed_kg_per_week').notNull(),
    askedKgPerWeek: doublePrecision('asked_kg_per_week').notNull(),
    daysLogged: integer('days_logged').notNull(),
    weighIns: integer('weigh_ins').notNull(),
    acknowledgedAt: timestamp('acknowledged_at', { precision: 3 }),
    undoneAt: timestamp('undone_at', { precision: 3 }),
    hungryDays: integer('hungry_days').default(0).notNull(),
    verdict: text().default('adjusted').notNull(),
  },
  (table) => [
    foreignKey({
      columns: [table.userId],
      foreignColumns: [user.id],
      name: 'budget_adjustment_user_id_fkey',
    })
      .onUpdate('cascade')
      .onDelete('cascade'),
    index('budget_adjustment_user_id_created_at_idx').on(table.userId, table.createdAt),
  ],
);

export const catalogEntry = pgTable(
  'catalog_entry',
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
    satFat: doublePrecision('sat_fat'),
    salt: doublePrecision(),
    grade: text(),
    nova: integer(),
    additives: text(),
    allergens: text(),
    organic: boolean().default(false).notNull(),
    servingG: doublePrecision('serving_g'),
    packageG: doublePrecision('package_g'),
    imageUrl: text('image_url'),
    scans: integer(),
    canonicalId: text('canonical_id'),
  },
  (table) => [
    index('catalog_entry_canonical_id_idx').on(table.canonicalId),
    index('catalog_entry_name_trgm').using('gin', sql`lower(name) gin_trgm_ops`),
  ],
);

export const coachLever = pgTable(
  'coach_lever',
  {
    id: text().primaryKey().$defaultFn(() => SecureRandom.uuidV4Unsafe()),
    userId: text('user_id').notNull(),
    weekOf: text('week_of').notNull(),
    title: text().notNull(),
    kind: text().notNull(),
    target: doublePrecision().notNull(),
    createdAt: timestamp('created_at', { precision: 3 })
      .default(sql`CURRENT_TIMESTAMP`)
      .notNull(),
  },
  (table) => [
    foreignKey({
      columns: [table.userId],
      foreignColumns: [user.id],
      name: 'coach_lever_user_id_fkey',
    })
      .onUpdate('cascade')
      .onDelete('cascade'),
    uniqueIndex('coach_lever_user_id_week_of_key').on(table.userId, table.weekOf),
  ],
);

export const coachMessage = pgTable(
  'coach_message',
  {
    id: text().primaryKey().$defaultFn(() => SecureRandom.uuidV4Unsafe()),
    /** Written order, which a timestamp cannot give within one millisecond. */
    sequence: bigint({ mode: 'number' }).generatedAlwaysAsIdentity(),
    userId: text('user_id').notNull(),
    role: text().notNull(),
    content: text().notNull(),
    createdAt: timestamp('created_at', { precision: 3 })
      .default(sql`CURRENT_TIMESTAMP`)
      .notNull(),
    meals: jsonb(),
    plate: jsonb(),
  },
  (table) => [
    foreignKey({
      columns: [table.userId],
      foreignColumns: [user.id],
      name: 'coach_message_user_id_fkey',
    })
      .onUpdate('cascade')
      .onDelete('cascade'),
    index('coach_message_user_id_created_at_sequence_idx').on(table.userId, table.createdAt, table.sequence),
  ],
);

export const correction = pgTable(
  'correction',
  {
    id: text().primaryKey().$defaultFn(() => SecureRandom.uuidV4Unsafe()),
    userId: text('user_id').notNull(),
    mealId: text('meal_id'),
    text: text().notNull(),
    createdAt: timestamp('created_at', { precision: 3 })
      .default(sql`CURRENT_TIMESTAMP`)
      .notNull(),
  },
  (table) => [
    foreignKey({
      columns: [table.userId],
      foreignColumns: [user.id],
      name: 'correction_user_id_fkey',
    })
      .onUpdate('cascade')
      .onDelete('cascade'),
    index('correction_user_id_created_at_idx').on(table.userId, table.createdAt),
  ],
);

export const fastedMoment = pgTable(
  'fasted_moment',
  {
    id: text().primaryKey().$defaultFn(() => SecureRandom.uuidV4Unsafe()),
    userId: text('user_id').notNull(),
    date: date({ mode: 'date' }).notNull(),
    mealType: mealType('meal_type').notNull(),
    createdAt: timestamp('created_at', { precision: 3 })
      .default(sql`CURRENT_TIMESTAMP`)
      .notNull(),
  },
  (table) => [
    foreignKey({
      columns: [table.userId],
      foreignColumns: [user.id],
      name: 'fasted_moment_user_id_fkey',
    })
      .onUpdate('cascade')
      .onDelete('cascade'),
    uniqueIndex('fasted_moment_user_id_date_meal_type_key').on(table.userId, table.date, table.mealType),
  ],
);

export const favorite = pgTable(
  'favorite',
  {
    id: text().primaryKey().$defaultFn(() => SecureRandom.uuidV4Unsafe()),
    userId: text('user_id').notNull(),
    kind: favoriteKind().notNull(),
    title: text().notNull(),
    items: jsonb().notNull(),
    totalKcal: integer('total_kcal').notNull(),
    sourceMealId: text('source_meal_id'),
    sourceItemId: text('source_item_id'),
    uses: integer().default(0).notNull(),
    createdAt: timestamp('created_at', { precision: 3 })
      .default(sql`CURRENT_TIMESTAMP`)
      .notNull(),
  },
  (table) => [
    foreignKey({
      columns: [table.userId],
      foreignColumns: [user.id],
      name: 'favorite_user_id_fkey',
    })
      .onUpdate('cascade')
      .onDelete('cascade'),
    index('favorite_user_id_kind_idx').on(table.userId, table.kind),
  ],
);

export const hungerDay = pgTable(
  'hunger_day',
  {
    id: text().primaryKey().$defaultFn(() => SecureRandom.uuidV4Unsafe()),
    userId: text('user_id').notNull(),
    date: date({ mode: 'date' }).notNull(),
    level: integer().notNull(),
    createdAt: timestamp('created_at', { precision: 3 })
      .default(sql`CURRENT_TIMESTAMP`)
      .notNull(),
  },
  (table) => [
    foreignKey({
      columns: [table.userId],
      foreignColumns: [user.id],
      name: 'hunger_day_user_id_fkey',
    })
      .onUpdate('cascade')
      .onDelete('cascade'),
    uniqueIndex('hunger_day_user_id_date_key').on(table.userId, table.date),
  ],
);

export const meal = pgTable(
  'meal',
  {
    id: text().primaryKey().$defaultFn(() => SecureRandom.uuidV4Unsafe()),
    userId: text('user_id').notNull(),
    eatenAt: timestamp('eaten_at', { precision: 3 }).notNull(),
    mealType: mealType('meal_type').notNull(),
    source: mealSource().notNull(),
    status: mealStatus().default('pending').notNull(),
    title: text().notNull(),
    totalKcal: integer('total_kcal').default(0).notNull(),
    kcalLow: integer('kcal_low').default(0).notNull(),
    kcalHigh: integer('kcal_high').default(0).notNull(),
    proteinG: doublePrecision('protein_g').default(0).notNull(),
    carbG: doublePrecision('carb_g').default(0).notNull(),
    fatG: doublePrecision('fat_g').default(0).notNull(),
    createdAt: timestamp('created_at', { precision: 3 })
      .default(sql`CURRENT_TIMESTAMP`)
      .notNull(),
    fiberG: doublePrecision('fiber_g').default(0).notNull(),
    alcoholG: doublePrecision('alcohol_g').default(0).notNull(),
    model: text(),
    scale: text(),
    scaleFactor: doublePrecision('scale_factor').default(1).notNull(),
    eatenShare: doublePrecision('eaten_share').default(1).notNull(),
    requestId: text('request_id'),
  },
  (table) => [
    foreignKey({
      columns: [table.userId],
      foreignColumns: [user.id],
      name: 'meal_user_id_fkey',
    })
      .onUpdate('cascade')
      .onDelete('cascade'),
    index('meal_user_id_eaten_at_idx').on(table.userId, table.eatenAt),
    uniqueIndex('meal_user_id_request_id_key').on(table.userId, table.requestId),
  ],
);

export const mealItem = pgTable(
  'meal_item',
  {
    id: text().primaryKey().$defaultFn(() => SecureRandom.uuidV4Unsafe()),
    mealId: text('meal_id').notNull(),
    name: text().notNull(),
    quantity: doublePrecision().notNull(),
    unit: text().notNull(),
    kcal: integer().notNull(),
    proteinG: doublePrecision('protein_g').notNull(),
    carbG: doublePrecision('carb_g').notNull(),
    fatG: doublePrecision('fat_g').notNull(),
    confidence: doublePrecision().default(0.5).notNull(),
    position: integer().default(0).notNull(),
    fiberG: doublePrecision('fiber_g').default(0).notNull(),
    alternatives: jsonb(),
    alcoholG: doublePrecision('alcohol_g').default(0).notNull(),
    grams: doublePrecision(),
    hidden: boolean().default(false).notNull(),
    photoId: text('photo_id'),
  },
  (table) => [
    foreignKey({
      columns: [table.mealId],
      foreignColumns: [meal.id],
      name: 'meal_item_meal_id_fkey',
    })
      .onUpdate('cascade')
      .onDelete('cascade'),
    foreignKey({
      columns: [table.photoId],
      foreignColumns: [mealPhoto.id],
      name: 'meal_item_photo_id_fkey',
    })
      .onUpdate('cascade')
      .onDelete('set null'),
    index('meal_item_meal_id_idx').on(table.mealId),
  ],
);

export const mealPhoto = pgTable(
  'meal_photo',
  {
    id: text().primaryKey().$defaultFn(() => SecureRandom.uuidV4Unsafe()),
    mealId: text('meal_id').notNull(),
    key: text().notNull(),
    takenAt: timestamp('taken_at', { precision: 3 })
      .default(sql`CURRENT_TIMESTAMP`)
      .notNull(),
    position: integer().default(0).notNull(),
  },
  (table) => [
    foreignKey({
      columns: [table.mealId],
      foreignColumns: [meal.id],
      name: 'meal_photo_meal_id_fkey',
    })
      .onUpdate('cascade')
      .onDelete('cascade'),
    index('meal_photo_meal_id_position_idx').on(table.mealId, table.position),
  ],
);

export const plannedMeal = pgTable(
  'planned_meal',
  {
    id: text().primaryKey().$defaultFn(() => SecureRandom.uuidV4Unsafe()),
    userId: text('user_id').notNull(),
    date: date({ mode: 'date' }).notNull(),
    mealType: mealType('meal_type').notNull(),
    title: text().notNull(),
    totalKcal: integer('total_kcal').default(0).notNull(),
    proteinG: doublePrecision('protein_g').default(0).notNull(),
    carbG: doublePrecision('carb_g').default(0).notNull(),
    fatG: doublePrecision('fat_g').default(0).notNull(),
    fiberG: doublePrecision('fiber_g').default(0).notNull(),
    minutes: integer(),
    ingredients: jsonb().default([]).notNull(),
    doneMealId: text('done_meal_id'),
    createdAt: timestamp('created_at', { precision: 3 })
      .default(sql`CURRENT_TIMESTAMP`)
      .notNull(),
    batchId: text('batch_id'),
    note: text(),
    description: text(),
    steps: jsonb().default([]).notNull(),
  },
  (table) => [
    foreignKey({
      columns: [table.batchId],
      foreignColumns: [batchCook.id],
      name: 'planned_meal_batch_id_fkey',
    })
      .onUpdate('cascade')
      .onDelete('set null'),
    foreignKey({
      columns: [table.userId],
      foreignColumns: [user.id],
      name: 'planned_meal_user_id_fkey',
    })
      .onUpdate('cascade')
      .onDelete('cascade'),
    uniqueIndex('planned_meal_done_meal_id_key').on(table.doneMealId),
    index('planned_meal_user_id_date_idx').on(table.userId, table.date),
    uniqueIndex('planned_meal_user_id_date_meal_type_key').on(table.userId, table.date, table.mealType),
  ],
);

export const portionFix = pgTable(
  'portion_fix',
  {
    id: text().primaryKey().$defaultFn(() => SecureRandom.uuidV4Unsafe()),
    userId: text('user_id').notNull(),
    source: mealSource().notNull(),
    name: text().notNull(),
    unit: text().notNull(),
    saidQuantity: doublePrecision('said_quantity').notNull(),
    realQuantity: doublePrecision('real_quantity').notNull(),
    saidKcal: integer('said_kcal').notNull(),
    realKcal: integer('real_kcal').notNull(),
    createdAt: timestamp('created_at', { precision: 3 })
      .default(sql`CURRENT_TIMESTAMP`)
      .notNull(),
  },
  (table) => [
    foreignKey({
      columns: [table.userId],
      foreignColumns: [user.id],
      name: 'portion_fix_user_id_fkey',
    })
      .onUpdate('cascade')
      .onDelete('cascade'),
    index('portion_fix_user_id_created_at_idx').on(table.userId, table.createdAt),
  ],
);

export const product = pgTable('product', {
  barcode: text().primaryKey(),
  name: text().notNull(),
  nameEn: text('name_en'),
  brand: text(),
  kcalPer100: doublePrecision('kcal_per100').notNull(),
  proteinPer100: doublePrecision('protein_per100').notNull(),
  carbPer100: doublePrecision('carb_per100').notNull(),
  fatPer100: doublePrecision('fat_per100').notNull(),
  servingG: doublePrecision('serving_g'),
  packageG: doublePrecision('package_g'),
  fetchedAt: timestamp('fetched_at', { precision: 3 })
    .default(sql`CURRENT_TIMESTAMP`)
    .notNull(),
  imageUrl: text('image_url'),
  fiberPer100: doublePrecision('fiber_per100').default(0).notNull(),
  additives: text().array(),
  allergens: text().array(),
  ingredients: text(),
  novaGroup: integer('nova_group'),
  nutriscoreGrade: text('nutriscore_grade'),
  nutriscorePoints: integer('nutriscore_points'),
  organic: boolean().default(false).notNull(),
  saltPer100: doublePrecision('salt_per100'),
  satFatPer100: doublePrecision('sat_fat_per100'),
  sugarsPer100: doublePrecision('sugars_per100'),
  version: integer().default(0).notNull(),
  beverage: boolean().default(false).notNull(),
  categories: text().array(),
  macrosFilled: boolean('macros_filled').default(false).notNull(),
  alcoholPer100: doublePrecision('alcohol_per100').default(0).notNull(),
});

export const profile = pgTable(
  'profile',
  {
    userId: text('user_id').primaryKey(),
    sex: sex().notNull(),
    birthYear: integer('birth_year').notNull(),
    heightCm: integer('height_cm').notNull(),
    weightKg: doublePrecision('weight_kg').notNull(),
    activityLevel: activityLevel('activity_level').notNull(),
    goal: goal().notNull(),
    rateKgPerWeek: doublePrecision('rate_kg_per_week').notNull(),
    updatedAt: timestamp('updated_at', { precision: 3 })
      .notNull()
      .$onUpdateFn(() => DateTime.toDateUtc(DateTime.nowUnsafe())),
    targetWeightKg: doublePrecision('target_weight_kg'),
    timeZone: text('time_zone').default('Europe/Paris').notNull(),
    expecting: boolean().default(false).notNull(),
    skippedMoments: mealType('skipped_moments')
      .array()
      .default(sql`ARRAY[]::meal_type[]`),
  },
  (table) => [
    foreignKey({
      columns: [table.userId],
      foreignColumns: [user.id],
      name: 'profile_user_id_fkey',
    })
      .onUpdate('cascade')
      .onDelete('cascade'),
  ],
);

/** A signed-in phone, written by Better Auth. It says who holds it and until when, nothing of where from. */
export const session = pgTable(
  'session',
  {
    id: text().primaryKey(),
    userId: text('user_id').notNull(),
    token: text().notNull(),
    expiresAt: timestamp('expires_at', { precision: 3 }).notNull(),
    ipAddress: text('ip_address'),
    userAgent: text('user_agent'),
    createdAt: timestamp('created_at', { precision: 3 })
      .default(sql`CURRENT_TIMESTAMP`)
      .notNull(),
    updatedAt: timestamp('updated_at', { precision: 3 })
      .default(sql`CURRENT_TIMESTAMP`)
      .notNull(),
  },
  (table) => [
    foreignKey({
      columns: [table.userId],
      foreignColumns: [user.id],
      name: 'session_user_id_fkey',
    })
      .onUpdate('cascade')
      .onDelete('cascade'),
    uniqueIndex('session_token_key').on(table.token),
    index('session_user_id_idx').on(table.userId),
  ],
);

export const shoppingItem = pgTable(
  'shopping_item',
  {
    id: text().primaryKey().$defaultFn(() => SecureRandom.uuidV4Unsafe()),
    userId: text('user_id').notNull(),
    name: text().notNull(),
    quantity: text(),
    checked: boolean().default(false).notNull(),
    plannedMealId: text('planned_meal_id'),
    createdAt: timestamp('created_at', { precision: 3 })
      .default(sql`CURRENT_TIMESTAMP`)
      .notNull(),
    batchId: text('batch_id'),
    usedFor: text('used_for'),
    alternative: text(),
  },
  (table) => [
    foreignKey({
      columns: [table.batchId],
      foreignColumns: [batchCook.id],
      name: 'shopping_item_batch_id_fkey',
    })
      .onUpdate('cascade')
      .onDelete('set null'),
    foreignKey({
      columns: [table.plannedMealId],
      foreignColumns: [plannedMeal.id],
      name: 'shopping_item_planned_meal_id_fkey',
    })
      .onUpdate('cascade')
      .onDelete('set null'),
    foreignKey({
      columns: [table.userId],
      foreignColumns: [user.id],
      name: 'shopping_item_user_id_fkey',
    })
      .onUpdate('cascade')
      .onDelete('cascade'),
    index('shopping_item_user_id_checked_idx').on(table.userId, table.checked),
  ],
);

export const subscription = pgTable(
  'subscription',
  {
    userId: text('user_id').primaryKey(),
    provider: text().notNull(),
    status: text().notNull(),
    expiresAt: timestamp('expires_at', { precision: 3 }),
    updatedAt: timestamp('updated_at', { precision: 3 })
      .notNull()
      .$onUpdateFn(() => DateTime.toDateUtc(DateTime.nowUnsafe())),
    /** When the store said what the row holds: an older event arriving late changes nothing. */
    lastEventAt: timestamp('last_event_at', { precision: 3 }),
  },
  (table) => [
    foreignKey({
      columns: [table.userId],
      foreignColumns: [user.id],
      name: 'subscription_user_id_fkey',
    })
      .onUpdate('cascade')
      .onDelete('cascade'),
  ],
);

export const user = pgTable(
  'users',
  {
    id: text().primaryKey().$defaultFn(() => SecureRandom.uuidV4Unsafe()),
    /** Null only for an account made before sign-in existed, which nobody can sign in to. */
    email: text(),
    emailVerified: boolean('email_verified').default(false).notNull(),
    /** Better Auth asks for both. Gloups keeps them empty. */
    name: text().default('').notNull(),
    image: text(),
    tier: tier().default('free').notNull(),
    quotaDate: date('quota_date', { mode: 'date' }),
    quotaUsed: integer('quota_used').default(0).notNull(),
    createdAt: timestamp('created_at', { precision: 3 })
      .default(sql`CURRENT_TIMESTAMP`)
      .notNull(),
    updatedAt: timestamp('updated_at', { precision: 3 })
      .default(sql`CURRENT_TIMESTAMP`)
      .notNull(),
    coachUsed: integer('coach_used').default(0).notNull(),
    coachWeek: date('coach_week', { mode: 'date' }),
    budgetAdjustKcal: integer('budget_adjust_kcal').default(0).notNull(),
    reviewAfter: timestamp('review_after', { precision: 3 }),
    healthConsentVersion: integer('health_consent_version'),
    healthConsentAt: timestamp('health_consent_at', { precision: 3 }),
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
    cookingLevel: text('cooking_level').default('easy').notNull(),
    novelty: boolean().default(false).notNull(),
  },
  (table) => [uniqueIndex('users_email_key').on(table.email)],
);

/** Short-lived proofs Better Auth hands out and takes back. */
export const verification = pgTable(
  'verification',
  {
    id: text().primaryKey(),
    identifier: text().notNull(),
    value: text().notNull(),
    expiresAt: timestamp('expires_at', { precision: 3 }).notNull(),
    createdAt: timestamp('created_at', { precision: 3 })
      .default(sql`CURRENT_TIMESTAMP`)
      .notNull(),
    updatedAt: timestamp('updated_at', { precision: 3 })
      .default(sql`CURRENT_TIMESTAMP`)
      .notNull(),
  },
  (table) => [index('verification_identifier_idx').on(table.identifier)],
);

export const weightEntry = pgTable(
  'weight_entry',
  {
    id: text().primaryKey().$defaultFn(() => SecureRandom.uuidV4Unsafe()),
    userId: text('user_id').notNull(),
    measuredAt: timestamp('measured_at', { precision: 3 }).notNull(),
    kg: doublePrecision().notNull(),
    source: dataSource().default('manual').notNull(),
  },
  (table) => [
    foreignKey({
      columns: [table.userId],
      foreignColumns: [user.id],
      name: 'weight_entry_user_id_fkey',
    })
      .onUpdate('cascade')
      .onDelete('cascade'),
    uniqueIndex('weight_entry_user_id_measured_at_key').on(table.userId, table.measuredAt),
  ],
);

export const weightTombstone = pgTable(
  'weight_tombstone',
  {
    userId: text('user_id').notNull(),
    measuredAt: timestamp('measured_at', { precision: 3 }).notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.userId, table.measuredAt], name: 'weight_tombstone_pkey' }),
    foreignKey({
      columns: [table.userId],
      foreignColumns: [user.id],
      name: 'weight_tombstone_user_id_fkey',
    })
      .onUpdate('cascade')
      .onDelete('cascade'),
  ],
);

/*
 * Agent access. Better Auth's OAuth provider writes these: the agents people
 * connect, what each may reach, and the tokens it holds. A person's grants and
 * tokens go with their account.
 */

const createdAt = () =>
  timestamp('created_at', { precision: 3 })
    .default(sql`CURRENT_TIMESTAMP`)
    .notNull();
const updatedAt = () =>
  timestamp('updated_at', { precision: 3 })
    .default(sql`CURRENT_TIMESTAMP`)
    .notNull();

/** An agent that registered itself to ask people for access. */
export const oauthClient = pgTable(
  'oauth_client',
  {
    id: text().primaryKey(),
    clientId: text('client_id').notNull(),
    clientSecret: text('client_secret'),
    clientDiscoveryId: text('client_discovery_id'),
    disabled: boolean().default(false),
    skipConsent: boolean('skip_consent'),
    enableEndSession: boolean('enable_end_session'),
    subjectType: text('subject_type'),
    scopes: text().array(),
    clientCredentialsScopes: text('client_credentials_scopes').array(),
    /** Null for an agent that registered itself without an account. */
    userId: text('user_id'),
    name: text(),
    uri: text(),
    icon: text(),
    contacts: text().array(),
    tos: text(),
    policy: text(),
    softwareId: text('software_id'),
    softwareVersion: text('software_version'),
    softwareStatement: text('software_statement'),
    redirectUris: text('redirect_uris').array().notNull(),
    postLogoutRedirectUris: text('post_logout_redirect_uris').array(),
    backchannelLogoutUri: text('backchannel_logout_uri'),
    backchannelLogoutSessionRequired: boolean('backchannel_logout_session_required'),
    tokenEndpointAuthMethod: text('token_endpoint_auth_method'),
    applicationType: text('application_type'),
    jwks: text(),
    jwksUri: text('jwks_uri'),
    grantTypes: text('grant_types').array(),
    responseTypes: text('response_types').array(),
    requirePKCE: boolean('require_pkce'),
    dpopBoundAccessTokens: boolean('dpop_bound_access_tokens'),
    referenceId: text('reference_id'),
    metadata: jsonb(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    foreignKey({ columns: [table.userId], foreignColumns: [user.id], name: 'oauth_client_user_id_fkey' })
      .onUpdate('cascade')
      .onDelete('cascade'),
    uniqueIndex('oauth_client_client_id_key').on(table.clientId),
    index('oauth_client_user_id_idx').on(table.userId),
  ],
);

/** What a token can be spent on: Gloups' MCP endpoint. */
export const oauthResource = pgTable(
  'oauth_resource',
  {
    id: text().primaryKey(),
    identifier: text().notNull(),
    name: text().notNull(),
    accessTokenTtl: integer('access_token_ttl'),
    refreshTokenTtl: integer('refresh_token_ttl'),
    signingAlgorithm: text('signing_algorithm'),
    signingKeyId: text('signing_key_id'),
    allowedScopes: text('allowed_scopes').array(),
    customClaims: jsonb('custom_claims'),
    dpopBoundAccessTokensRequired: boolean('dpop_bound_access_tokens_required'),
    disabled: boolean(),
    policyVersion: integer('policy_version'),
    metadata: jsonb(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [uniqueIndex('oauth_resource_identifier_key').on(table.identifier)],
);

export const oauthClientResource = pgTable(
  'oauth_client_resource',
  {
    id: text().primaryKey(),
    clientId: text('client_id').notNull(),
    resourceId: text('resource_id').notNull(),
    metadata: jsonb(),
    createdAt: createdAt(),
  },
  (table) => [
    foreignKey({
      columns: [table.clientId],
      foreignColumns: [oauthClient.clientId],
      name: 'oauth_client_resource_client_id_fkey',
    })
      .onUpdate('cascade')
      .onDelete('cascade'),
    foreignKey({
      columns: [table.resourceId],
      foreignColumns: [oauthResource.identifier],
      name: 'oauth_client_resource_resource_id_fkey',
    })
      .onUpdate('cascade')
      .onDelete('cascade'),
    index('oauth_client_resource_client_id_idx').on(table.clientId),
    index('oauth_client_resource_resource_id_idx').on(table.resourceId),
  ],
);

/** A long-lived grant an agent swaps for fresh access tokens. Kept as a hash. */
export const oauthRefreshToken = pgTable(
  'oauth_refresh_token',
  {
    id: text().primaryKey(),
    token: text().notNull(),
    clientId: text('client_id').notNull(),
    sessionId: text('session_id'),
    userId: text('user_id').notNull(),
    referenceId: text('reference_id'),
    authorizationCodeId: text('authorization_code_id'),
    resources: text().array(),
    requestedUserInfoClaims: text('requested_user_info_claims').array(),
    scopes: text().array().notNull(),
    expiresAt: timestamp('expires_at', { precision: 3 }).notNull(),
    revoked: timestamp({ precision: 3 }),
    rotatedAt: timestamp('rotated_at', { precision: 3 }),
    rotationReplayResponse: text('rotation_replay_response'),
    rotationReplayExpiresAt: timestamp('rotation_replay_expires_at', { precision: 3 }),
    authTime: timestamp('auth_time', { precision: 3 }),
    confirmation: jsonb(),
    createdAt: createdAt(),
  },
  (table) => [
    foreignKey({
      columns: [table.clientId],
      foreignColumns: [oauthClient.clientId],
      name: 'oauth_refresh_token_client_id_fkey',
    })
      .onUpdate('cascade')
      .onDelete('cascade'),
    foreignKey({ columns: [table.sessionId], foreignColumns: [session.id], name: 'oauth_refresh_token_session_id_fkey' })
      .onUpdate('cascade')
      .onDelete('set null'),
    foreignKey({ columns: [table.userId], foreignColumns: [user.id], name: 'oauth_refresh_token_user_id_fkey' })
      .onUpdate('cascade')
      .onDelete('cascade'),
    uniqueIndex('oauth_refresh_token_token_key').on(table.token),
    index('oauth_refresh_token_client_id_idx').on(table.clientId),
    index('oauth_refresh_token_session_id_idx').on(table.sessionId),
    index('oauth_refresh_token_user_id_idx').on(table.userId),
    index('oauth_refresh_token_authorization_code_id_idx').on(table.authorizationCodeId),
  ],
);

/** A short-lived token an agent sends to the MCP endpoint. Kept as a hash. */
export const oauthAccessToken = pgTable(
  'oauth_access_token',
  {
    id: text().primaryKey(),
    token: text().notNull(),
    clientId: text('client_id').notNull(),
    sessionId: text('session_id'),
    userId: text('user_id'),
    referenceId: text('reference_id'),
    authorizationCodeId: text('authorization_code_id'),
    resources: text().array(),
    requestedUserInfoClaims: text('requested_user_info_claims').array(),
    refreshId: text('refresh_id'),
    scopes: text().array().notNull(),
    expiresAt: timestamp('expires_at', { precision: 3 }).notNull(),
    revoked: timestamp({ precision: 3 }),
    confirmation: jsonb(),
    createdAt: createdAt(),
  },
  (table) => [
    foreignKey({
      columns: [table.clientId],
      foreignColumns: [oauthClient.clientId],
      name: 'oauth_access_token_client_id_fkey',
    })
      .onUpdate('cascade')
      .onDelete('cascade'),
    foreignKey({ columns: [table.sessionId], foreignColumns: [session.id], name: 'oauth_access_token_session_id_fkey' })
      .onUpdate('cascade')
      .onDelete('set null'),
    foreignKey({ columns: [table.userId], foreignColumns: [user.id], name: 'oauth_access_token_user_id_fkey' })
      .onUpdate('cascade')
      .onDelete('cascade'),
    foreignKey({
      columns: [table.refreshId],
      foreignColumns: [oauthRefreshToken.id],
      name: 'oauth_access_token_refresh_id_fkey',
    })
      .onUpdate('cascade')
      .onDelete('cascade'),
    uniqueIndex('oauth_access_token_token_key').on(table.token),
    index('oauth_access_token_client_id_idx').on(table.clientId),
    index('oauth_access_token_session_id_idx').on(table.sessionId),
    index('oauth_access_token_user_id_idx').on(table.userId),
    index('oauth_access_token_refresh_id_idx').on(table.refreshId),
    index('oauth_access_token_authorization_code_id_idx').on(table.authorizationCodeId),
  ],
);

/** What a person allowed an agent to reach. Taking it back ends the agent's access. */
export const oauthConsent = pgTable(
  'oauth_consent',
  {
    id: text().primaryKey(),
    clientId: text('client_id').notNull(),
    userId: text('user_id'),
    referenceId: text('reference_id'),
    resources: text().array(),
    requestedUserInfoClaims: text('requested_user_info_claims').array(),
    scopes: text().array().notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    foreignKey({ columns: [table.clientId], foreignColumns: [oauthClient.clientId], name: 'oauth_consent_client_id_fkey' })
      .onUpdate('cascade')
      .onDelete('cascade'),
    foreignKey({ columns: [table.userId], foreignColumns: [user.id], name: 'oauth_consent_user_id_fkey' })
      .onUpdate('cascade')
      .onDelete('cascade'),
    index('oauth_consent_client_id_idx').on(table.clientId),
    index('oauth_consent_user_id_idx').on(table.userId),
  ],
);

/** Client assertions already seen, so none is accepted twice. */
export const oauthClientAssertion = pgTable('oauth_client_assertion', {
  id: text().primaryKey(),
  expiresAt: timestamp('expires_at', { precision: 3 }).notNull(),
});
