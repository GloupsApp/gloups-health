import { Effect } from 'effect';
import { eq } from 'drizzle-orm';
import * as tables from '../db/schema';
import { requireRow } from '../db/rows';
import { NotFoundException } from '../http/errors';
import { Logger } from '../logger';
import type { Database } from '../db/database';
import { defineAgentTool, type Agent, type AgentConversationEvent } from '../ai/agent.service';
import { QuotaExhaustedException, QuotaService, type QuotaState } from '../account/http/quota';
import type { AnalysisService } from '../logging/http/analysis.routes';
import type { ProgressReports } from '../progress/application/progress-reports';
import { UserId } from '../shared/domain/user-id';
import type { Days } from '../logging/application/days';
import { COACH_SYSTEM_PROMPT, buildCoachContext } from './coach-prompt';
import type { MealsService } from '../logging/http/meals';
import { personalContext } from '../logging/infrastructure/analysis/context';
import { describeKitchen } from '../account/domain/kitchen';
import { readKitchen } from '../account/infrastructure/kitchen-reader';
import { z } from 'zod';
import {
  coachPlateSchema,
  dayKey,
  dayWindow,
  leverKindSchema,
  leverSchema,
  leverWeek,
  mondayOf,
  plateDescription,
  type CoachPlate,
  type DayPoint,
  type Lever,
  type LeverKind,
  type Progress,
} from '@mioum/contracts';
import { localMoment } from '../logging/infrastructure/analysis/clock';

/** What the screen shows, newest last. Older turns stay in the table. */
const HISTORY_SHOWN = 50;
const HISTORY_TURNS = 10;
/**
 * The thread of a conversation, not its transcript. An answer that ran long
 * must not push the day's numbers out of the prompt, so the window is counted
 * in characters and the oldest turns fall off first.
 */
const HISTORY_CHARS = 2500;
/** Room for a few meals noted one after the other, then the answer. */
const MAX_TOOL_ROUNDS = 6;
const DAY_MS = 86_400_000;
/** As far back as the phone reads the scale on its first sync. */
const WEIGHT_MONTHS = 24;
const DEFAULT_ZONE = 'Europe/Paris';
/** Handed to the model when a tool needs an analysis the free tier no longer has today. */
const NO_ANALYSIS_LEFT =
  "Plus d'analyse gratuite aujourd'hui, rien n'a été noté: dis-le-lui, le compteur repart demain et elle peut noter le repas à la main dans le journal.";

/** A meal the coach touched in a turn, kept with the answer so the thread can show it. */
export interface CoachMeal {
  id: string;
  title: string;
  totalKcal: number;
  action: 'logged' | 'fixed' | 'removed';
  /** Set on an addition taken back out of the journal since. */
  undone?: boolean;
}

export interface CoachReply {
  text: string;
  meals: CoachMeal[];
  /** Set when this turn chose the week's lever. */
  lever: Lever | null;
  /** Set when this turn portioned out a plate. */
  plate: CoachPlate | null;
  /** The answer as stored, so the phone can note its plate later. */
  messageId: string;
  quota: QuotaState;
}

const MOMENT_LABEL: Record<string, string> = {
  breakfast: 'petit-déjeuner',
  lunch: 'déjeuner',
  dinner: 'dîner',
  snack: 'collation',
};

const GOAL_LABEL: Record<string, string> = {
  LOSE: 'perdre du poids',
  MAINTAIN: 'maintenir son poids',
  GAIN: 'prendre du muscle',
};

/** How each lever reads as a rule the model can quote back. */
const LEVER_RULE: Record<LeverKind, (target: number) => string> = {
  protein: (target) => `au moins ${target} g de protéines dans la journée`,
  fiber: (target) => `au moins ${target} g de fibres dans la journée`,
  budget: (target) =>
    target > 0
      ? `pas plus de ${target} kcal au-dessus de l'objectif du jour`
      : "rester dans l'objectif du jour",
  logged: () => 'noter sa journée en entier',
};

const ACTION_LABEL: Record<CoachMeal['action'], string> = {
  logged: 'noté',
  fixed: 'corrigé',
  removed: 'retiré',
};

const mealsColumn = z.array(
  z.object({
    id: z.string(),
    title: z.string(),
    totalKcal: z.number(),
    action: z.enum(['logged', 'fixed', 'removed']),
  }),
);

export class CoachService {
  private readonly logger = new Logger(CoachService.name);

  constructor(
    private readonly db: Database,
    private readonly agent: Agent,
    private readonly quota: QuotaService,
    private readonly analysis: AnalysisService,
    private readonly progress: ProgressReports['Service'],
    private readonly days: Days['Service'],
    private readonly meals: MealsService,
  ) {}

  /**
   * Closes the conversation. A chat log nobody scrolls is worth less than a
   * clean slate: what the coach needs to know about someone lives in their
   * meals and their corrections, not in last week's small talk.
   */
  clear(userId: string) {
    return this.db
      .delete(tables.coachMessage)
      .where(eq(tables.coachMessage.userId, userId))
      .pipe(Effect.asVoid);
  }

  /** Her latest lever, this week's or an older one the phone reads as past. */
  lever(userId: string) {
    return Effect.map(
      this.db.query.coachLever.findFirst({
        where: { userId },
        orderBy: { weekOf: 'desc' },
        columns: { weekOf: true, title: true, kind: true, target: true },
      }),
      (row) => {
        const parsed = leverSchema.safeParse(row);
        return parsed.success ? parsed.data : null;
      },
    );
  }

  history(userId: string) {
    return Effect.gen({ self: this }, function* () {
      const recent = yield* this.db.query.coachMessage.findMany({
        where: { userId },
        orderBy: { createdAt: 'desc' },
        limit: HISTORY_SHOWN,
        columns: { id: true, role: true, content: true, createdAt: true, meals: true, plate: true },
      });
      const thread = recent.reverse().map((message) => ({
        id: message.id,
        role: message.role,
        content: message.content,
        createdAt: message.createdAt,
        meals: readMeals(message.meals),
        plate: readPlate(message.plate),
      }));

      // An addition taken back since, from the bubble or the journal, reads as such.
      const added = thread.flatMap((message) =>
        message.meals.filter((meal) => meal.action === 'logged').map((meal) => meal.id),
      );
      if (added.length === 0) return thread;
      const kept = yield* this.db.query.meal.findMany({
        where: { userId, id: { in: added } },
        columns: { id: true },
      });
      const still = new Set(kept.map((meal) => meal.id));
      for (const message of thread) {
        for (const meal of message.meals) {
          if (meal.action === 'logged' && !still.has(meal.id)) meal.undone = true;
        }
      }
      return thread;
    });
  }

  /**
   * Notes the plate an answer portioned out, once: the meal joins the answer's
   * meals, so the thread shows it noted and can take it back like any other.
   */
  notePlate(userId: string, messageId: string) {
    return Effect.gen({ self: this }, function* () {
      const message = yield* this.db.query.coachMessage.findFirst({
        where: { id: messageId, userId, role: 'assistant' },
        columns: { meals: true, plate: true },
      });
      const plate = readPlate(message?.plate);
      if (!message || plate === null) return yield* Effect.fail(new NotFoundException('plate_not_found'));

      const meals = readMeals(message.meals);
      if (plate.mealId !== undefined) {
        const kept = yield* this.db.query.meal.findFirst({
          where: { id: plate.mealId, userId },
          columns: { id: true },
        });
        const noted = meals.find((meal) => meal.id === plate.mealId);
        if (kept !== undefined && noted !== undefined) return noted;
      }

      const result = yield* this.analysis.analyseText({
        userId,
        text: plateDescription(plate),
        eatenAt: new Date(),
        source: 'text',
      });
      const meal: CoachMeal = {
        id: result.meal.id,
        title: result.meal.title,
        totalKcal: result.meal.totalKcal,
        action: 'logged',
      };
      const [saved] = yield* this.db
        .update(tables.coachMessage)
        .set({ meals: [...meals, meal], plate: { ...plate, mealId: meal.id } })
        .where(eq(tables.coachMessage.id, messageId))
        .returning({ id: tables.coachMessage.id });
      requireRow(saved);
      return meal;
    });
  }

  ask(userId: string, question: string, emit: (event: AgentConversationEvent) => Effect.Effect<void>) {
    return Effect.gen({ self: this }, function* () {
      const askedAt = new Date();
      const quota = yield* this.quota.consumeCoach(userId, askedAt);
      const reply = yield* this.converse(userId, question, quota, emit).pipe(
        Effect.tapError(() =>
          Effect.gen({ self: this }, function* () {
            if (quota.limit !== null) yield* this.quota.releaseCoach(userId, askedAt);
            yield* this.logger.error('Coach turn failed');
          }),
        ),
      );

      // The question is stamped when it was asked rather than when the answer
      // came back: written together they would share an instant, and a thread
      // read back by time could hand over the answer before the question.
      const [, answer] = yield* this.db.transaction((tx) =>
        Effect.all([
          Effect.map(
            tx
              .insert(tables.coachMessage)
              .values({ userId, role: 'user', content: question, createdAt: askedAt })
              .returning({ id: tables.coachMessage.id }),
            (rows) => requireRow(rows[0]),
          ),
          Effect.map(
            tx
              .insert(tables.coachMessage)
              .values({
                userId,
                role: 'assistant',
                content: reply.text,
                meals: reply.meals.length > 0 ? reply.meals : undefined,
                plate: reply.plate === null ? undefined : reply.plate,
              })
              .returning({ id: tables.coachMessage.id }),
            (rows) => requireRow(rows[0]),
          ),
        ]),
      );

      return { ...reply, messageId: answer.id } satisfies CoachReply;
    });
  }

  private converse(
    userId: string,
    question: string,
    quota: QuotaState,
    emit: (event: AgentConversationEvent) => Effect.Effect<void>,
  ) {
    return Effect.gen({ self: this }, function* () {
      const profile = yield* this.db.query.profile.findFirst({ where: { userId } });
      const timeZone = profile?.timeZone ?? DEFAULT_ZONE;
      const context = yield* this.buildContext(userId, profile, timeZone);
      const past = yield* this.db.query.coachMessage.findMany({
        where: { userId },
        orderBy: { createdAt: 'desc' },
        limit: HISTORY_TURNS,
      });

      const kept: string[] = [];
      let budget = HISTORY_CHARS;
      for (const message of past) {
        // What a turn did to the journal travels with its words, so "annule ça"
        // has something to point at.
        const done = readMeals(message.meals)
          .map((meal) => `${ACTION_LABEL[meal.action]}: ${meal.title}, ${meal.totalKcal} kcal`)
          .join('; ');
        const line = `${message.role === 'user' ? 'Elle' : 'Toi'}: ${message.content}${done === '' ? '' : ` [${done}]`}`;
        if (line.length > budget) break;
        budget -= line.length;
        kept.unshift(line);
      }
      const history = kept.join('\n\n');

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

      let reply = answer.text;
      if (reply.length === 0) {
        // A turn that ran out of rounds may still have done what was asked.
        reply =
          touched.length > 0
            ? touched
                .map((meal) => `${meal.title} ${ACTION_LABEL[meal.action]}, ${meal.totalKcal} kcal.`)
                .join(' ')
            : "Je n'ai pas réussi à aller au bout, reformule ?";
      }
      return { text: reply, meals: touched, lever: chosen, plate, quota };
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
          this.lever(userId),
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

/** Where the week's lever stands, or the invitation to choose one. */
function leverLine(lever: Lever | null, days: DayPoint[], today: string): string {
  const thisWeek = mondayOf(today);
  if (lever === null) {
    return "Pas encore de défi de la semaine: quand elle demande un conseil de fond, propose-lui une habitude à tenir cette semaine et fixe-la avec set_lever si elle l'accepte.";
  }
  const week = leverWeek(lever, days, today);
  const kept = week.filter((one) => one === 'kept').length;
  const rule = `${lever.title} (${LEVER_RULE[lever.kind](lever.target)})`;
  if (lever.weekOf === thisWeek) {
    const past = week.filter((one) => one !== 'ahead').length;
    return `Défi de cette semaine: ${rule}, tenu ${kept} ${kept === 1 ? 'jour' : 'jours'} sur ${past} déjà passés. Parles-en quand c'est utile, sans le ressasser.`;
  }
  return `Défi de la semaine du ${lever.weekOf}: ${rule}, tenu ${kept} jours sur 7. Rien de fixé cette semaine: propose de le garder, de le monter d'un cran ou d'en changer quand elle demande un conseil.`;
}

const NO_DATE: Record<string, string> = {
  reached: 'objectif déjà atteint',
  plateau: 'pas de date: la tendance est plate sur quatre semaines',
  wrong_way: "pas de date: la tendance va dans l'autre sens que l'objectif",
  too_far: 'pas de date: au rythme actuel, plus de deux ans',
};

/**
 * The long view, read from what the progress screen already computed: the
 * road to the goal, the last four weeks, and what keeps coming back.
 */
function overview(progress: Progress): string[] {
  const lines: string[] = [];

  if (progress.target !== null) {
    let road = `Départ ${progress.target.startKg} kg le ${progress.target.startDate}, objectif ${progress.target.kg} kg`;
    if (progress.projection !== null) {
      road += `, atteint vers le ${progress.projection.onDate} au rythme actuel (entre le ${progress.projection.earliest} et ${progress.projection.latest === null ? 'plus tard' : `le ${progress.projection.latest}`})`;
    } else if (progress.noProjection === 'few_weights') {
      road += `, pas encore de date: il manque ${progress.weighInsMissing} pesées pour une tendance`;
    } else if (progress.noProjection !== null && NO_DATE[progress.noProjection] !== undefined) {
      road += `, ${NO_DATE[progress.noProjection]}`;
    }
    lines.push(`${road}.`);
  }

  lines.push(
    `Régularité: ${progress.consistency.logged} jours notés sur les ${progress.consistency.of} derniers.`,
  );

  // Four finished weeks, most recent first; today is still being eaten.
  const finished = progress.month.slice(-29, -1);
  for (let week = 3; week >= 0; week -= 1) {
    const days = finished.slice(week * 7, week * 7 + 7);
    const counted = days.filter((one) => one.logged && one.complete);
    const label = `Semaine du ${days[0]?.date ?? '?'}`;
    if (counted.length === 0) {
      lines.push(`${label}: rien de complet noté.`);
      continue;
    }
    lines.push(
      `${label}: ${counted.length} jours complets, ${average(counted, (one) => one.consumedKcal)} kcal en moyenne pour un objectif du jour de ${average(counted, (one) => one.budgetKcal)}, ${average(counted, (one) => one.proteinG)} g de protéines, ${average(counted, (one) => one.fiberG)} g de fibres.`,
    );
  }

  const counted = finished.filter((one) => one.logged && one.complete);
  const weekend = counted.filter((one) => isWeekend(one.date));
  const weekdays = counted.filter((one) => !isWeekend(one.date));
  if (weekend.length >= 2 && weekdays.length >= 4) {
    const gap = (days: DayPoint[]) => average(days, (one) => one.consumedKcal - one.budgetKcal);
    lines.push(
      `Écart à l'objectif du jour: ${signed(gap(weekdays))} kcal en semaine, ${signed(gap(weekend))} kcal le week-end.`,
    );
  }

  if (progress.balance !== null) {
    const observed = progress.balance.observedKgPerWeek;
    lines.push(
      `Bilan sur quatre semaines: dépense estimée ${progress.balance.spentKcal} kcal par jour, mangé ${progress.balance.eatenKcal}, soit ${signed(progress.balance.expectedKgPerWeek)} kg par semaine attendus${observed === null ? '' : `, ${signed(Math.round(observed * 10) / 10)} kg observés sur la balance`}.`,
    );
  }

  if (progress.hunger.answered > 0) {
    const why =
      progress.hunger.factor === 'snack'
        ? ', surtout les jours sans collation'
        : progress.hunger.factor === 'protein'
          ? ', surtout les jours où les protéines restent basses'
          : '';
    lines.push(
      `Faim le soir: ${progress.hunger.hungry} soirs sur ${progress.hunger.answered} renseignés${why}.`,
    );
  }

  if (progress.corrections !== null && Math.abs(progress.corrections.bias) >= 0.05) {
    lines.push(
      `Ses rectifications montrent que les estimations ${progress.corrections.bias > 0 ? 'surestiment' : 'sous-estiment'} ses portions d'environ ${Math.round(Math.abs(progress.corrections.bias) * 100)} %.`,
    );
  }

  return lines;
}

function average(days: DayPoint[], value: (day: DayPoint) => number): number {
  let total = 0;
  for (const day of days) total += value(day);
  return Math.round(total / days.length);
}

function isWeekend(date: string): boolean {
  const weekday = new Date(`${date}T12:00:00.000Z`).getUTCDay();
  return weekday === 0 || weekday === 6;
}

function signed(value: number): string {
  return `${value > 0 ? '+' : ''}${value}`;
}

function readPlate(column: unknown): CoachPlate | null {
  const parsed = coachPlateSchema.safeParse(column);
  return parsed.success ? parsed.data : null;
}

function readMeals(column: unknown): CoachMeal[] {
  const parsed = mealsColumn.safeParse(column);
  return parsed.success ? parsed.data : [];
}

/**
 * When a meal was eaten, from what she said: a day back and a time on her own
 * clock. Nothing said is now; a time still ahead today is now too.
 */
function eatenAt(now: Date, timeZone: string, daysAgo: number, time: string | undefined): Date {
  if (daysAgo === 0 && time === undefined) return now;
  const { start } = dayWindow(dayKey(new Date(now.getTime() - daysAgo * DAY_MS), timeZone), timeZone);
  const [hours, minutes] = (time ?? '12:00').split(':').map(Number);
  const at = new Date(start.getTime() + (hours * 60 + minutes) * 60_000);
  return at > now ? now : at;
}

/** One average per period, oldest first, for readings already in time order. */
function averageBy(entries: { measuredAt: Date; kg: number }[], period: (date: Date) => string): string[] {
  const sums = new Map<string, { total: number; count: number }>();
  for (const entry of entries) {
    const key = period(entry.measuredAt);
    const sum = sums.get(key);
    if (sum === undefined) sums.set(key, { total: entry.kg, count: 1 });
    else {
      sum.total += entry.kg;
      sum.count += 1;
    }
  }
  return [...sums].map(([key, sum]) => `${key}: ${Math.round((sum.total / sum.count) * 10) / 10} kg`);
}
