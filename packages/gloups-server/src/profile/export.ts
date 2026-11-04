import type { PrismaService } from '../prisma/prisma.service';

/**
 * Everything kept about one person, as they would carry it elsewhere: one
 * query per table, only the columns that mean something outside this server.
 */
export async function readExport(prisma: PrismaService, userId: string) {
  const [user, meals, weighIns, activityDays, plannedMeals, favorites, coachMessages] = await Promise.all([
    prisma.user.findUniqueOrThrow({
      where: { id: userId },
      select: {
        createdAt: true,
        tier: true,
        equipment: true,
        household: true,
        diet: true,
        allergies: true,
        dislikes: true,
        pantry: true,
        cookingLevel: true,
        novelty: true,
        profile: {
          select: {
            sex: true,
            birthYear: true,
            heightCm: true,
            weightKg: true,
            activityLevel: true,
            goal: true,
            rateKgPerWeek: true,
            targetWeightKg: true,
            timeZone: true,
            expecting: true,
            skippedMoments: true,
          },
        },
      },
    }),
    prisma.meal.findMany({
      where: { userId },
      orderBy: { eatenAt: 'asc' },
      select: {
        eatenAt: true,
        mealType: true,
        source: true,
        status: true,
        title: true,
        totalKcal: true,
        proteinG: true,
        carbG: true,
        fatG: true,
        fiberG: true,
        alcoholG: true,
        eatenShare: true,
        items: {
          orderBy: { position: 'asc' },
          select: {
            name: true,
            quantity: true,
            unit: true,
            grams: true,
            kcal: true,
            proteinG: true,
            carbG: true,
            fatG: true,
            fiberG: true,
            alcoholG: true,
          },
        },
      },
    }),
    prisma.weightEntry.findMany({
      where: { userId },
      orderBy: { measuredAt: 'asc' },
      select: { measuredAt: true, kg: true, source: true },
    }),
    prisma.activityDay.findMany({
      where: { userId },
      orderBy: { date: 'asc' },
      select: { date: true, activeKcal: true, steps: true, source: true },
    }),
    prisma.plannedMeal.findMany({
      where: { userId },
      orderBy: [{ date: 'asc' }, { mealType: 'asc' }],
      select: {
        date: true,
        mealType: true,
        title: true,
        totalKcal: true,
        proteinG: true,
        carbG: true,
        fatG: true,
        fiberG: true,
        minutes: true,
        ingredients: true,
        description: true,
        steps: true,
      },
    }),
    prisma.favorite.findMany({
      where: { userId },
      orderBy: { createdAt: 'asc' },
      select: { kind: true, title: true, totalKcal: true, items: true, createdAt: true },
    }),
    prisma.coachMessage.findMany({
      where: { userId },
      orderBy: { createdAt: 'asc' },
      select: { role: true, content: true, createdAt: true },
    }),
  ]);

  const { profile, createdAt, tier, ...kitchen } = user;
  return {
    exportedAt: new Date(),
    account: { createdAt, tier },
    profile,
    kitchen,
    meals,
    weighIns,
    activityDays: activityDays.map((day) => ({ ...day, date: day.date.toISOString().slice(0, 10) })),
    plannedMeals: plannedMeals.map((meal) => ({ ...meal, date: meal.date.toISOString().slice(0, 10) })),
    favorites,
    coachMessages,
  };
}
