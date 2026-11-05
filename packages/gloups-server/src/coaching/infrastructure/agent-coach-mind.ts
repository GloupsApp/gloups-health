import { Effect, Layer } from 'effect';
import * as tables from '../../db/schema';
import { NotFoundException } from '../../http/errors';
import { Database } from '../../db/database';
import { defineAgentTool, type Agent } from '../../ai/agent.service';
import { QuotaExhaustedException, type QuotaService } from '../../account/http/quota';
import type { AnalysisService } from '../../logging/http/analysis.routes';
import type { ProgressReports } from '../../progress/application/progress-reports';
import { UserId } from '../../shared/domain/user-id';
import type { Days } from '../../logging/application/days';
import {
  averageBy,
  eatenAt,
  GOAL_LABEL,
  LEVER_RULE,
  leverLine,
  MOMENT_LABEL,
  overview,
  replyOf,
  threadWindow,
  type CoachMeal,
} from '../domain/coach';
import { COACH_SYSTEM_PROMPT, buildCoachContext } from './coach-prompt';
import type { MealsService } from '../../logging/http/meals';
import { personalContext } from '../../logging/infrastructure/analysis/context';
import { describeKitchen } from '../../account/domain/kitchen';
import { readKitchen } from '../../account/infrastructure/kitchen-reader';
import { z } from 'zod';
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
} from '@gloups/contracts';
import { localMoment } from '../../logging/infrastructure/analysis/clock';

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
  return new CoachUpstream({ cause });
}

class CoachMindAdapter {
  constructor(
    private readonly db: Database,
    private readonly agent: Agent,
    private readonly analysis: AnalysisService,
    private readonly progress: ProgressReports['Service'],
    private readonly days: Days['Service'],
    private readonly meals: MealsService,
    private readonly threads: CoachThreads['Service'],
  ) {}

  converse(userId: string, question: string, emit: (event: CoachEvent) => Effect.Effect<void>) {
    return Effect.gen({ self: this }, function* () {
      const profile = yield* this.db.query.profile.findFirst({ where: { userId } });
      const timeZone = profile?.timeZone ?? DEFAULT_ZONE;
      const context = yield* this.buildContext(userId, profile, timeZone);
      const past = yield* this.db.query.coachMessage.findMany({
        where: { userId },
        orderBy: { createdAt: 'desc' },
        limit: HISTORY_TURNS,
      });

      const history = threadWindow(
        past.map((message) => ({ ...message, meals: readMeals(message.meals) })),
      );

      const touched: CoachMeal[] = [];
      let chosen: Lever | null = null;
      let plate: CoachPlate | null = null;
      // Without a word on which meal, the one noted last is the one meant.
      const target = (mealId: string | undefined) =>
        Effect.gen({ self: this }, function* () {
          if (mealId !== undefined) return mealId;
          const latest = yield* this.db.query.meal.findFirst({
            where: { userId, status: 'ANALYZED' },
            orderBy: { eatenAt: 'desc' },
            columns: { id: true },
          });
          return latest?.id ?? null;
        });

      const text = [
        history.length > 0 ? `Ce que vous vous êtes déjà dit:\n\n${history}` : '',
        `Où elle en est:\n\n${context}`,
        `Sa question:\n\n${question}`,
      ]
        .filter((part) => part.length > 0)
        .join('\n\n---\n\n');

      // The loop belongs to the SDK: it calls the tools and comes back with the
      // answer, so nothing here has to shuttle tool results by hand.
      const answer = yield* this.agent.converse(
        {
          system: COACH_SYSTEM_PROMPT,
          text,
          maxTurns: MAX_TOOL_ROUNDS,
          effort: 'low',
          spend: { userId, purpose: 'coach' },
          tools: [
            defineAgentTool({
              name: 'log_meal',
              description:
                "Ajoute un repas au journal de la personne. À utiliser dès qu'elle demande de noter quelque chose, un appel par repas.",
              input: {
                description: z.string().describe("Le repas tel qu'elle le décrit."),
                daysAgo: z
                  .number()
                  .int()
                  .min(0)
                  .max(6)
                  .optional()
                  .describe("0 pour aujourd'hui, 1 pour hier. À omettre si elle ne dit rien du jour."),
                time: z
                  .string()
                  .regex(/^([01]\d|2[0-3]):[0-5]\d$/)
                  .optional()
                  .describe(
                    "L'heure chez elle, HH:mm, quand elle la donne ou qu'elle dit 'ce matin', 'à midi', 'hier soir'.",
                  ),
              },
              handler: (input) =>
                this.analysis
                  .analyseText({
                    userId,
                    text: input.description,
                    eatenAt: eatenAt(new Date(), timeZone, input.daysAgo ?? 0, input.time),
                    source: 'text',
                  })
                  .pipe(
                    Effect.map(({ meal }) => {
                      touched.push({
                        id: meal.id,
                        title: meal.title,
                        totalKcal: meal.totalKcal,
                        action: 'logged',
                      });
                      return `Ajouté: ${meal.title}, ${meal.totalKcal} kcal.`;
                    }),
                    Effect.catchIf(
                      (error) => error instanceof QuotaExhaustedException,
                      () => Effect.succeed(NO_ANALYSIS_LEFT),
                    ),
                  ),
            }),
            defineAgentTool({
              name: 'fix_meal',
              description:
                "Corrige un repas déjà noté d'après ce que la personne dit: une portion, un aliment en trop ou en moins.",
              input: {
                correction: z.string().describe('La correction, dans ses mots.'),
                mealId: z
                  .string()
                  .optional()
                  .describe(
                    "L'identifiant du repas visé, pris dans la liste du jour. À omettre pour le dernier noté.",
                  ),
              },
              handler: (input) =>
                Effect.gen({ self: this }, function* () {
                  const id = yield* target(input.mealId);
                  if (id === null) return 'Aucun repas à corriger.';
                  const { meal } = yield* this.meals.correct(userId, id, input.correction);
                  touched.push({
                    id: meal.id,
                    title: meal.title,
                    totalKcal: meal.totalKcal,
                    action: 'fixed',
                  });
                  return `Corrigé: ${meal.title}, ${meal.totalKcal} kcal maintenant.`;
                }).pipe(
                  Effect.catch((error) => {
                    if (error instanceof NotFoundException) return Effect.succeed("Ce repas n'existe pas.");
                    if (error instanceof QuotaExhaustedException) return Effect.succeed(NO_ANALYSIS_LEFT);
                    return Effect.fail(error);
                  }),
                ),
            }),
            defineAgentTool({
              name: 'remove_meal',
              description:
                "Retire un repas du journal, quand elle dit qu'elle ne l'a pas mangé ou qu'il est en double.",
              input: {
                mealId: z
                  .string()
                  .optional()
                  .describe(
                    "L'identifiant du repas visé, pris dans la liste du jour. À omettre pour le dernier noté.",
                  ),
              },
              handler: (input) =>
                Effect.gen({ self: this }, function* () {
                  const id = yield* target(input.mealId);
                  if (id === null) return 'Aucun repas à retirer.';
                  const meal = yield* this.db.query.meal.findFirst({
                    where: { id, userId },
                    columns: { title: true, totalKcal: true },
                  });
                  if (!meal) return "Ce repas n'existe pas.";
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
                title: z
                  .string()
                  .max(40)
                  .describe("Le repas, à la deuxième personne: 'Ton dîner', 'Ton déjeuner'."),
                items: z
                  .array(
                    z.object({
                      name: z
                        .string()
                        .max(60)
                        .describe("L'aliment, précis: 'patate douce rôtie', 'viande hachée 5 %'."),
                      quantity: z
                        .string()
                        .max(30)
                        .describe("La quantité lisible: '250 g', '1 c. à c.', '2 œufs'."),
                    }),
                  )
                  .min(1)
                  .max(8),
                totalKcal: z.number().int().min(0).describe("Le total de l'assiette, en kcal."),
                proteinG: z.number().int().min(0).describe("Les protéines de l'assiette, en grammes."),
              },
              handler: (input) =>
                Effect.sync(() => {
                  const parsed = coachPlateSchema.safeParse(input);
                  if (!parsed.success) return 'Carte refusée: vérifie les aliments et les quantités.';
                  plate = parsed.data;
                  return 'Carte affichée sous ta réponse. Ne répète pas les quantités dans ton texte.';
                }),
            }),
            defineAgentTool({
              name: 'set_lever',
              description:
                "Fixe le défi de la semaine: une seule habitude, mesurable chaque jour, qu'elle a acceptée. Remplace celui de cette semaine s'il y en a un.",
              input: {
                title: z
                  .string()
                  .min(3)
                  .max(60)
                  .describe(
                    "L'habitude en quelques mots, à la deuxième personne implicite: '90 g de protéines par jour'.",
                  ),
                kind: leverKindSchema.describe(
                  "protein: grammes de protéines par jour; fiber: grammes de fibres par jour; budget: rester sous l'objectif du jour plus une marge en kcal; logged: noter la journée en entier.",
                ),
                target: z
                  .number()
                  .min(0)
                  .max(500)
                  .describe(
                    "Grammes pour protein et fiber, marge en kcal pour budget (0 pour l'objectif du jour tout court), 0 pour logged.",
                  ),
              },
              handler: (input) =>
                Effect.gen({ self: this }, function* () {
                  const weekOf = mondayOf(dayKey(new Date(), timeZone));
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
              input: { days: z.number().int().min(1).max(90).describe('Nombre de jours à remonter.') },
              handler: ({ days }) =>
                Effect.gen({ self: this }, function* () {
                  const recent = yield* this.progress.days(UserId.make(userId), days);
                  return recent
                    .map(
                      (day) =>
                        `${day.date}: ${day.logged ? `${day.consumedKcal} kcal sur ${day.budgetKcal}, ${Math.round(day.proteinG)} g de protéines` : 'rien noté'}`,
                    )
                    .join('\n');
                }),
            }),
            defineAgentTool({
              name: 'read_weights',
              description:
                'Lit son poids semaine par semaine quand la question demande plus de détail que les moyennes par mois déjà fournies.',
              input: { weeks: z.number().int().min(1).max(52).describe('Nombre de semaines à remonter.') },
              handler: ({ weeks }) =>
                Effect.gen({ self: this }, function* () {
                  const entries = yield* this.db.query.weightEntry.findMany({
                    where: { userId, measuredAt: { gte: new Date(Date.now() - weeks * 7 * DAY_MS) } },
                    orderBy: { measuredAt: 'asc' },
                    columns: { measuredAt: true, kg: true },
                  });
                  if (entries.length === 0) return 'Aucune pesée sur cette période.';
                  return averageBy(entries, (date) => {
                    const monday = new Date(date.getTime() - ((date.getUTCDay() + 6) % 7) * DAY_MS);
                    return `semaine du ${monday.toISOString().slice(0, 10)}`;
                  }).join('\n');
                }),
            }),
          ],
        },
        emit,
      );

      const reply = replyOf(answer.text, touched);
      return { text: reply, meals: touched, lever: chosen, plate } satisfies CoachTurn;
    });
  }

  private buildContext(
    userId: string,
    profile: typeof tables.profile.$inferSelect | undefined,
    timeZone: string,
  ) {
    return Effect.gen({ self: this }, function* () {
      const now = new Date();
      const since = new Date(now);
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
        goal: GOAL_LABEL[profile?.goal ?? 'MAINTAIN'] ?? 'maintenir son poids',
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
        weightMonths: averageBy(weights, (date) => date.toISOString().slice(0, 7)),
        recentDays: progress.month.slice(-7).map((one) => ({
          date: one.date,
          consumedKcal: one.consumedKcal,
          budgetKcal: one.budgetKcal,
          logged: one.logged,
        })),
        overview: [...overview(progress), leverLine(lever, progress.month, today)],
        todayMeals: day.meals.map(
          (meal) =>
            `${MOMENT_LABEL[meal.mealType]} à ${clock.format(meal.eatenAt)} (id ${meal.id}): ${meal.title}, ${meal.totalKcal} kcal`,
        ),
        planned: day.planned.map(
          (meal) => `${MOMENT_LABEL[meal.mealType]}: ${meal.title}, ${meal.totalKcal} kcal`,
        ),
        habits: personal.habits,
        table: [
          ...(profile !== undefined && (profile.skippedMoments?.length ?? 0) > 0
            ? [
                `Elle saute d'habitude: ${(profile.skippedMoments ?? []).map((moment) => MOMENT_LABEL[moment.toLowerCase()]).join(', ')}. C'est voulu, en jeûne par exemple: ne lui propose pas ce repas, et une journée sans lui est complète.`,
              ]
            : []),
          ...(day.fasted.length > 0
            ? [`Aujourd'hui elle a sauté: ${day.fasted.map((moment) => MOMENT_LABEL[moment]).join(', ')}.`]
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

export function coachMindLayer(
  agent: Agent,
  analysis: AnalysisService,
  progress: ProgressReports['Service'],
  days: Days['Service'],
  meals: MealsService,
) {
  return Layer.effect(
    CoachMind,
    Effect.gen(function* () {
      const db = yield* Database;
      const threads = yield* CoachThreads;
      const adapter = new CoachMindAdapter(db, agent, analysis, progress, days, meals, threads);

      return CoachMind.of({
        converse: (userId, question, emit) =>
          adapter.converse(userId, question, emit).pipe(Effect.mapError(upstream)),
        logPlate: (userId, plate) =>
          analysis
            .analyseText({ userId, text: plateDescription(plate), eatenAt: new Date(), source: 'text' })
            .pipe(
              Effect.map(({ meal }) => ({
                id: meal.id,
                title: meal.title,
                totalKcal: meal.totalKcal,
                action: 'logged' as const,
              })),
              Effect.mapError(upstream),
            ),
      });
    }),
  );
}

export function coachQuestionsLayer(quota: QuotaService) {
  return Layer.succeed(
    CoachQuestions,
    CoachQuestions.of({
      consume: (userId, now) => quota.consumeCoach(userId, now).pipe(Effect.mapError(upstream)),
      release: (userId, now) => quota.releaseCoach(userId, now),
    }),
  );
}
