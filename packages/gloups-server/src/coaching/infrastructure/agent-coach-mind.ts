import { Array as Arr, Clock, DateTime, Effect, Layer, Schema, String as Str } from 'effect';
import * as tables from '../../db/schema';
import { Database } from '../../db/database';
import { defineAgentTool, Agent } from '../../ai/agent';
import { Quota } from '../../account/application/quota';
import { asUpstream, type Upstream } from '../../shared/domain/refusals';
import { Analysis } from '../../logging/application/analysis';
import { ProgressReports } from '../../progress/application/progress-reports';
import type { Language } from '../../shared/domain/language';
import { UserId } from '../../shared/domain/user-id';
import { Days } from '../../logging/application/days';
import {
  averageBy,
  eatenAt,
  GOAL_LABEL,
  LEVER_RULE,
  leverLine,
  MOMENT_LABEL,
  overview,
  plateQuantity,
  replyOf,
  threadWindow,
  type CoachMeal,
} from '../domain/coach';
import { COACH_SYSTEM_PROMPT, buildCoachContext } from './coach-prompt';
import { Meals } from '../../logging/application/meals';
import { MEAL_FAILURE_CODE, MealUpstream } from '../../logging/domain/errors';
import { personalContext } from '../../logging/infrastructure/analysis/context';
import { describeKitchen } from '../../account/domain/kitchen';
import { readKitchen } from '../../account/infrastructure/kitchen-reader';
import {
  CoachMind,
  CoachQuestions,
  CoachThreads,
  CoachUpstream,
  type CoachEvent,
  type CoachTurn,
} from '../application/coach-ports';
import { readMeals } from './drizzle-coach-threads';
import {
  coachPlateSchema,
  dayKey,
  leverKindSchema,
  mondayOf,
  plateDescription,
  type CoachPlate,
  type Lever,
  safeParse,
  text as boundedText,
  maxText,
  between,
  integerBetween,
  integerAtLeast,
  list,
} from '@gloups/contracts';
import { localMoment } from '../../logging/infrastructure/analysis/clock';
import { dateAt } from '../../shared/domain/wall-clock';

/** The turns read back into the prompt, before the character window applies. */
const HISTORY_TURNS = 10;
/** Room for a few meals noted one after the other, then the answer. */
const MAX_TOOL_ROUNDS = 6;
const DAY_MS = 86_400_000;
/** As far back as the phone reads the scale on its first sync. */
const WEIGHT_MONTHS = 24;
const DEFAULT_ZONE = 'Europe/Paris';
/** Handed to the model when a tool needs an analysis the free tier no longer has today. */
const NO_ANALYSIS_LEFT =
  "Plus d'analyse gratuite aujourd'hui, rien n'a été noté: dis-le-lui, le compteur repart demain et elle peut noter le repas à la main dans le journal.";

function upstream(cause: Error) {
  return CoachUpstream.make({ cause: asUpstream(cause) });
}

/** Spent quota aside, a tool that fails tells the model what went wrong in a word. */
function toolFailure(error: Error & { readonly _tag?: string }): Error {
  if (Schema.is(MealUpstream)(error)) return error.cause;
  const code = MEAL_FAILURE_CODE[error._tag as keyof typeof MEAL_FAILURE_CODE];
  return code === undefined ? error : new Error(code);
}

function spentQuota(cause: Upstream) {
  return cause._tag === 'QuotaExhausted';
}

class CoachMindAdapter {
  constructor(
    private readonly db: Database['Service'],
    private readonly agent: Agent['Service'],
    private readonly analysis: Analysis['Service'],
    private readonly progress: ProgressReports['Service'],
    private readonly days: Days['Service'],
    private readonly meals: Meals['Service'],
    private readonly threads: CoachThreads['Service'],
  ) {}

  converse(
    userId: UserId,
    question: string,
    language: Language,
    emit: (event: CoachEvent) => Effect.Effect<void>,
  ) {
    return Effect.gen({ self: this }, function* () {
      const profile = yield* this.db.query.profile.findFirst({ where: { userId } });
      const timeZone = profile?.timeZone ?? DEFAULT_ZONE;
      const context = yield* this.buildContext(userId, profile, timeZone);
      const past = yield* this.db.query.coachMessage.findMany({
        where: { userId },
        orderBy: { createdAt: 'desc', sequence: 'desc' },
        limit: HISTORY_TURNS,
      });

      const history = threadWindow(Arr.map(past, (message) => ({ ...message, meals: readMeals(message.meals) })));

      const touched: CoachMeal[] = [];
      let chosen: Lever | null = null;
      let plate: CoachPlate | null = null;
      // Without a word on which meal, the one noted last is the one meant.
      const target = (mealId: string | undefined) =>
        Effect.gen({ self: this }, function* () {
          if (mealId !== undefined) return mealId;
          const latest = yield* this.db.query.meal.findFirst({
            where: { userId, status: 'analyzed' },
            orderBy: { eatenAt: 'desc' },
            columns: { id: true },
          });
          return latest?.id ?? null;
        });

      const text = Arr.join(
        Arr.filter(
          [
            history.length > 0 ? `Ce que vous vous êtes déjà dit:\n\n${history}` : '',
            `Où elle en est:\n\n${context}`,
            `Sa question:\n\n${question}`,
          ],
          (part) => part.length > 0,
        ),
        '\n\n---\n\n',
      );

      // The loop belongs to the SDK: it calls the tools and comes back with the
      // answer, so nothing here has to shuttle tool results by hand.
      const answer = yield* this.agent.converse(
        {
          system: COACH_SYSTEM_PROMPT,
          text,
          maxTurns: MAX_TOOL_ROUNDS,
          effort: 'low',
          spend: { userId, purpose: 'coach' },
          language,
          tools: [
            defineAgentTool({
              name: 'log_meal',
              description:
                "Ajoute un repas au journal de la personne. À utiliser dès qu'elle demande de noter quelque chose, un appel par repas.",
              input: {
                description: Schema.String.annotate({ description: "Le repas tel qu'elle le décrit." }),
                daysAgo: Schema.optionalKey(
                  integerBetween(0, 6).annotate({
                    description: "0 pour aujourd'hui, 1 pour hier. À omettre si elle ne dit rien du jour.",
                  }),
                ),
                time: Schema.optionalKey(
                  Schema.String.check(Schema.isPattern(/^([01]\d|2[0-3]):[0-5]\d$/u)).annotate({
                    description:
                      "L'heure chez elle, HH:mm, quand elle la donne ou qu'elle dit 'ce matin', 'à midi', 'hier soir'.",
                  }),
                ),
              },
              handler: (input) =>
                DateTime.nowAsDate
                  .pipe(
                    Effect.flatMap((now) =>
                      this.analysis.analyseText({
                        userId,
                        text: input.description,
                        eatenAt: eatenAt(now, timeZone, input.daysAgo ?? 0, input.time),
                        source: 'text',
                        language,
                      }),
                    ),
                    Effect.map(({ meal }) => {
                      touched.push({
                        id: meal.id,
                        title: meal.title,
                        totalKcal: meal.totalKcal,
                        action: 'logged',
                      });
                      return `Ajouté: ${meal.title}, ${meal.totalKcal} kcal.`;
                    }),
                    Effect.catch((error) =>
                      error._tag === 'MealUpstream' && spentQuota(error.cause)
                        ? Effect.succeed(NO_ANALYSIS_LEFT)
                        : error.pipe(toolFailure, Effect.fail),
                    ),
                  ),
            }),
            defineAgentTool({
              name: 'fix_meal',
              description:
                "Corrige un repas déjà noté d'après ce que la personne dit: une portion, un aliment en trop ou en moins.",
              input: {
                correction: Schema.String.annotate({ description: 'La correction, dans ses mots.' }),
                mealId: Schema.optionalKey(Schema.String).annotate({
                  description:
                    "L'identifiant du repas visé, pris dans la liste du jour. À omettre pour le dernier noté.",
                }),
              },
              handler: (input) =>
                Effect.gen({ self: this }, function* () {
                  const id = yield* target(input.mealId);
                  if (id === null) return 'Aucun repas à corriger.';
                  const { meal } = yield* this.meals.correct(userId, id, input.correction, language);
                  touched.push({
                    id: meal.id,
                    title: meal.title,
                    totalKcal: meal.totalKcal,
                    action: 'fixed',
                  });
                  return `Corrigé: ${meal.title}, ${meal.totalKcal} kcal maintenant.`;
                }).pipe(
                  Effect.catch((error) => {
                    if (error._tag === 'MealNotFound') return Effect.succeed("Ce repas n'existe pas.");
                    if (error._tag === 'MealUpstream' && spentQuota(error.cause)) {
                      return Effect.succeed(NO_ANALYSIS_LEFT);
                    }
                    return error.pipe(toolFailure, Effect.fail);
                  }),
                ),
            }),
            defineAgentTool({
              name: 'remove_meal',
              description:
                "Retire un repas du journal, quand elle dit qu'elle ne l'a pas mangé ou qu'il est en double.",
              input: {
                mealId: Schema.optionalKey(Schema.String).annotate({
                  description:
                    "L'identifiant du repas visé, pris dans la liste du jour. À omettre pour le dernier noté.",
                }),
              },
              handler: (input) =>
                Effect.gen({ self: this }, function* () {
                  const id = yield* target(input.mealId);
                  if (id === null) return 'Aucun repas à retirer.';
                  const meal = yield* this.db.query.meal.findFirst({
                    where: { id, userId },
                    columns: { title: true, totalKcal: true },
                  });
                  if (meal === undefined) return "Ce repas n'existe pas.";
                  yield* this.meals.remove(userId, id);
                  touched.push({ id, title: meal.title, totalKcal: meal.totalKcal, action: 'removed' });
                  return `Retiré: ${meal.title}.`;
                }),
            }),
            defineAgentTool({
              name: 'show_plate',
              description:
                "Affiche une carte d'assiette sous ta réponse: les aliments, la quantité de chacun, le total. À utiliser dès que tu donnes des quantités pour un repas, une fois par réponse; elle pourra la noter d'un geste.",
              input: {
                title: maxText(40).annotate({
                  description: "Le repas, à la deuxième personne, dans la langue de la conversation: 'Ton dîner' ou 'Your dinner'.",
                }),
                items: list(
                  Schema.Struct({
                    name: maxText(60).annotate({
                      description: "L'aliment, précis, dans la langue de la conversation: 'patate douce rôtie' ou 'roasted sweet potato'.",
                    }),
                    quantity: maxText(30).annotate({
                      description: "La quantité lisible, dans la langue de la conversation: '250 g', '1 c. à c.', '2 œufs' en français; '250 g', '1 tsp', '2 eggs' en anglais.",
                    }),
                  }),
                  { min: 1, max: 8 },
                ),
                totalKcal: integerAtLeast(0).annotate({ description: "Le total de l'assiette, en kcal." }),
                proteinG: integerAtLeast(0).annotate({
                  description: "Les protéines de l'assiette, en grammes.",
                }),
              },
              handler: (input) =>
                Effect.sync(() => {
                  const parsed = safeParse(coachPlateSchema, input);
                  if (!parsed.success) return 'Carte refusée: vérifie les aliments et les quantités.';
                  plate = {
                    ...parsed.data,
                    items: Arr.map(parsed.data.items, (item) => ({ ...item, quantity: plateQuantity(item.quantity, language) })),
                  };
                  return 'Carte affichée. Écris quand même une ou deux phrases sur ce repas, sans répéter les quantités ni dire où se trouve la carte.';
                }),
            }),
            defineAgentTool({
              name: 'set_lever',
              description:
                "Fixe le défi de la semaine: une seule habitude, mesurable chaque jour, qu'elle a acceptée. Remplace celui de cette semaine s'il y en a un.",
              input: {
                title: boundedText(3, 60).annotate({
                  description:
                    "L'habitude en quelques mots, à la deuxième personne implicite, dans la langue de la conversation: '90 g de protéines par jour' ou '90 g of protein a day'.",
                }),
                kind: leverKindSchema.annotate({
                  description:
                    "protein: grammes de protéines par jour; fiber: grammes de fibres par jour; budget: rester sous l'objectif du jour plus une marge en kcal; logged: noter la journée en entier.",
                }),
                target: between(0, 500).annotate({
                  description:
                    "Grammes pour protein et fiber, marge en kcal pour budget (0 pour l'objectif du jour tout court), 0 pour logged.",
                }),
              },
              handler: (input) =>
                Effect.gen({ self: this }, function* () {
                  const now = yield* DateTime.nowAsDate;
                  const weekOf = mondayOf(dayKey(now, timeZone));
                  const lever: Lever = {
                    weekOf,
                    title: input.title,
                    kind: input.kind,
                    target: Math.round(input.target),
                  };
                  yield* this.db
                    .insert(tables.coachLever)
                    .values({ userId, ...lever })
                    .onConflictDoUpdate({
                      target: [tables.coachLever.userId, tables.coachLever.weekOf],
                      set: { title: lever.title, kind: lever.kind, target: lever.target },
                    });
                  chosen = lever;
                  return `Défi de la semaine fixé: ${lever.title} (${LEVER_RULE[lever.kind](lever.target)}).`;
                }),
            }),
            defineAgentTool({
              name: 'read_days',
              description:
                "Lit les journées d'une période donnée quand la question porte au-delà des quatre semaines déjà résumées.",
              input: { days: integerBetween(1, 90).annotate({ description: 'Nombre de jours à remonter.' }) },
              handler: ({ days }) =>
                Effect.gen({ self: this }, function* () {
                  const recent = yield* this.progress.days(UserId.make(userId), days);
                  return Arr.join(
                    Arr.map(
                      recent,
                      (day) =>
                        `${day.date}: ${day.logged ? `${day.consumedKcal} kcal sur ${day.budgetKcal}, ${Math.round(day.proteinG)} g de protéines` : 'rien noté'}`,
                    ),
                    '\n',
                  );
                }),
            }),
            defineAgentTool({
              name: 'read_weights',
              description:
                'Lit son poids semaine par semaine quand la question demande plus de détail que les moyennes par mois déjà fournies.',
              input: {
                weeks: integerBetween(1, 52).annotate({ description: 'Nombre de semaines à remonter.' }),
              },
              handler: ({ weeks }) =>
                Effect.gen({ self: this }, function* () {
                  const now = yield* Clock.currentTimeMillis;
                  const entries = yield* this.db.query.weightEntry.findMany({
                    where: { userId, measuredAt: { gte: dateAt(now - weeks * 7 * DAY_MS) } },
                    orderBy: { measuredAt: 'asc' },
                    columns: { measuredAt: true, kg: true },
                  });
                  if (entries.length === 0) return 'Aucune pesée sur cette période.';
                  const weekly = averageBy(entries, (date) => {
                    const monday = DateTime.toDate(
                      DateTime.makeUnsafe(date.getTime() - ((date.getUTCDay() + 6) % 7) * DAY_MS),
                    );
                    return `semaine du ${Str.slice(monday.toISOString(), 0, 10)}`;
                  });
                  return Arr.join(weekly, '\n');
                }),
            }),
          ],
        },
        emit,
      );

      const reply = replyOf(answer.text, touched, language, plate !== null);
      return { text: reply, meals: touched, lever: chosen, plate } satisfies CoachTurn;
    });
  }

  private buildContext(
    userId: UserId,
    profile: typeof tables.profile.$inferSelect | undefined,
    timeZone: string,
  ) {
    return Effect.gen({ self: this }, function* () {
      const now = yield* DateTime.nowAsDate;
      const since = dateAt(now.getTime());
      since.setUTCMonth(since.getUTCMonth() - WEIGHT_MONTHS);
      // Her midnight, not the server's: a question asked at 00:30 in Paris is
      // about the new day even while UTC is still on the old one.
      const today = dayKey(now, timeZone);
      const [progress, day, personal, weights, kitchen, lever] = yield* Effect.all(
        [
          this.progress.get(UserId.make(userId), now),
          this.days.getDay(UserId.make(userId), today, now),
          personalContext(this.db, userId),
          this.db.query.weightEntry.findMany({
            where: { userId, measuredAt: { gte: since } },
            orderBy: { measuredAt: 'asc' },
            columns: { measuredAt: true, kg: true },
          }),
          readKitchen(this.db, userId),
          this.threads.lever(UserId.make(userId)),
        ],
        { concurrency: 'unbounded' },
      );

      const clock = new Intl.DateTimeFormat('fr-FR', { hour: '2-digit', minute: '2-digit', timeZone });
      const calendar = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'long', timeZone });
      const lastWeighIn = weights.at(-1);

      return buildCoachContext({
        now: localMoment(now, timeZone),
        goal: GOAL_LABEL[profile?.goal ?? 'maintain'] ?? 'maintenir son poids',
        // The day screen's own figures, so the coach never contradicts it.
        budgetKcal: day.budgetKcal,
        consumedKcal: day.consumedKcal,
        remainingKcal: day.remainingKcal,
        leftAfterPlannedKcal: day.remainingKcal - day.plannedKcal,
        macros: [
          { label: 'protéines', ...day.protein },
          { label: 'glucides', ...day.carb },
          { label: 'lipides', ...day.fat },
          { label: 'fibres', ...day.fiber },
        ],
        targetWeightKg: progress.target?.kg ?? null,
        latestWeightKg: progress.latestKg,
        latestWeightDay: lastWeighIn === undefined ? null : calendar.format(lastWeighIn.measuredAt),
        weightRateKgPerWeek: progress.trend?.ratePerWeekKg ?? null,
        weightRateErrorKg: progress.trend?.rateErrorKg ?? null,
        weightMonths: averageBy(weights, (date) => Str.slice(date.toISOString(), 0, 7)),
        recentDays: Arr.map(progress.month.slice(-7), (one) => ({
          date: one.date,
          consumedKcal: one.consumedKcal,
          budgetKcal: one.budgetKcal,
          logged: one.logged,
        })),
        overview: [...overview(progress), leverLine(lever, progress.month, today)],
        todayMeals: Arr.map(
          day.meals,
          (meal) =>
            `${MOMENT_LABEL[meal.mealType]} à ${clock.format(meal.eatenAt)} (id ${meal.id}): ${meal.title}, ${meal.totalKcal} kcal`,
        ),
        planned: Arr.map(
          day.planned,
          (meal) => `${MOMENT_LABEL[meal.mealType]}: ${meal.title}, ${meal.totalKcal} kcal`,
        ),
        habits: personal.habits,
        table: [
          ...(profile !== undefined && (profile.skippedMoments?.length ?? 0) > 0
            ? [
                `Elle saute d'habitude: ${Arr.join(
                  Arr.map(profile.skippedMoments ?? [], (moment) => MOMENT_LABEL[moment]),
                  ', ',
                )}. C'est voulu, en jeûne par exemple: ne lui propose pas ce repas, et une journée sans lui est complète.`,
              ]
            : []),
          ...(day.fasted.length > 0
            ? [`Aujourd'hui elle a sauté: ${Arr.join(
                Arr.map(day.fasted, (moment) => MOMENT_LABEL[moment]),
                ', ',
              )}.`]
            : []),
          ...(profile?.expecting === true
            ? [
                'Elle est enceinte ou allaite: jamais de déficit, et ses besoins se voient avec sa sage-femme ou son médecin.',
              ]
            : []),
          ...describeKitchen(kitchen, { equipment: false }),
        ],
        portions: personal.portions,
        corrections: personal.corrections,
      });
    });
  }
}

export const coachMindLayer = Layer.effect(
  CoachMind,
  Effect.gen(function* () {
    const agent = yield* Agent;
    const analysis = yield* Analysis;
    const progress = yield* ProgressReports;
    const days = yield* Days;
    const meals = yield* Meals;
    const db = yield* Database;
    const threads = yield* CoachThreads;
    const adapter = new CoachMindAdapter(db, agent, analysis, progress, days, meals, threads);

    return CoachMind.of({
      converse: (userId, question, language, emit) =>
        adapter.converse(userId, question, language, emit).pipe(Effect.mapError(upstream)),
      logPlate: (userId, plate, language, requestId) =>
        DateTime.nowAsDate
          .pipe(
            Effect.flatMap((now) =>
              analysis.analyseText({
                userId,
                text: plateDescription(plate),
                eatenAt: now,
                source: 'text',
                requestId,
                language,
              }),
            ),
            Effect.mapBoth({
              onSuccess: ({ meal }) => ({
                id: meal.id,
                title: meal.title,
                totalKcal: meal.totalKcal,
                action: 'logged' as const,
              }),
              onFailure: upstream,
            }),
          ),
    });
  }),
);

export const coachQuestionsLayer = Layer.effect(
  CoachQuestions,
  Effect.gen(function* () {
    const quota = yield* Quota;
    return CoachQuestions.of({
      consume: (userId, now) => quota.consumeCoach(userId, now).pipe(Effect.mapError(upstream)),
      release: (userId, now) => quota.releaseCoach(userId, now),
    });
  }),
);
