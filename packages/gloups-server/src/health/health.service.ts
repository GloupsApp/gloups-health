import { Injectable, NotFoundException } from '@nestjs/common';
import type { DataSource } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';

export interface DailyActivity {
  date: string;
  activeKcal: number;
  steps: number;
}

export interface WeightReading {
  measuredAt: Date;
  kg: number;
}

export interface WeighIn {
  id: string;
  measuredAt: Date;
  kg: number;
  source: DataSource;
}

const weighInColumns = { id: true, measuredAt: true, kg: true, source: true } as const;

export interface SyncSummary {
  daysWritten: number;
  weightsWritten: number;
  weightsSkipped: number;
}

@Injectable()
export class HealthService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Apple only lets HealthKit be read on the device, so the phone pushes a
   * digest and the server never talks to the health store itself.
   */
  async sync(
    userId: string,
    input: { activity: DailyActivity[]; weights: WeightReading[] },
  ): Promise<SyncSummary> {
    for (const day of input.activity) {
      const date = new Date(`${day.date}T00:00:00.000Z`);
      await this.prisma.activityDay.upsert({
        where: { userId_date: { userId, date } },
        update: {
          activeKcal: day.activeKcal,
          steps: day.steps,
          source: 'HEALTH',
        },
        create: {
          userId,
          date,
          activeKcal: day.activeKcal,
          steps: day.steps,
          source: 'HEALTH',
        },
      });
    }

    // A first sync can carry two years of readings, so they are compared and
    // written in bulk rather than one round trip each.
    const instants = { in: input.weights.map((reading) => reading.measuredAt) };
    const [existing, tombstones] =
      input.weights.length === 0
        ? [[], []]
        : await Promise.all([
            this.prisma.weightEntry.findMany({
              where: { userId, measuredAt: instants },
              select: { measuredAt: true, kg: true, source: true },
            }),
            this.prisma.weightTombstone.findMany({
              where: { userId, measuredAt: instants },
              select: { measuredAt: true },
            }),
          ]);
    const stored = new Map(existing.map((entry) => [entry.measuredAt.getTime(), entry]));
    const deleted = new Set(tombstones.map((tombstone) => tombstone.measuredAt.getTime()));

    let weightsSkipped = 0;
    const fresh: WeightReading[] = [];
    const changed: WeightReading[] = [];
    for (const reading of input.weights) {
      const entry = stored.get(reading.measuredAt.getTime());
      // A value the user typed in wins over the same instant coming back from
      // the health store, and one they deleted stays deleted.
      if (entry?.source === 'MANUAL' || deleted.has(reading.measuredAt.getTime())) weightsSkipped += 1;
      else if (entry === undefined) fresh.push(reading);
      else if (entry.kg !== reading.kg) changed.push(reading);
    }

    if (fresh.length > 0 || changed.length > 0) {
      await this.prisma.$transaction([
        this.prisma.weightEntry.createMany({
          data: fresh.map((reading) => ({ userId, ...reading, source: 'HEALTH' as const })),
          skipDuplicates: true,
        }),
        ...changed.map((reading) =>
          this.prisma.weightEntry.update({
            where: { userId_measuredAt: { userId, measuredAt: reading.measuredAt } },
            data: { kg: reading.kg, source: 'HEALTH' },
          }),
        ),
      ]);
    }

    const weightsWritten = input.weights.length - weightsSkipped;

    await this.refreshProfileWeight(userId);
    return { daysWritten: input.activity.length, weightsWritten, weightsSkipped };
  }

  async recordWeight(userId: string, kg: number, measuredAt: Date): Promise<void> {
    await this.prisma.weightEntry.upsert({
      where: { userId_measuredAt: { userId, measuredAt } },
      update: { kg, source: 'MANUAL' },
      create: { userId, measuredAt, kg, source: 'MANUAL' },
    });
    await this.refreshProfileWeight(userId);
  }

  async history(userId: string, days: number): Promise<WeighIn[]> {
    const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
    return this.prisma.weightEntry.findMany({
      where: { userId, measuredAt: { gte: since } },
      orderBy: { measuredAt: 'desc' },
      select: weighInColumns,
    });
  }

  /** A reading put right is the person's word from then on, so a sync no longer overwrites it. */
  async editWeight(userId: string, id: string, kg: number): Promise<WeighIn> {
    const { count } = await this.prisma.weightEntry.updateMany({
      where: { id, userId },
      data: { kg, source: 'MANUAL' },
    });
    if (count === 0) throw new NotFoundException('weight_not_found');
    await this.refreshProfileWeight(userId);
    return this.prisma.weightEntry.findUniqueOrThrow({ where: { id }, select: weighInColumns });
  }

  /**
   * The instant is remembered: a Santé reading, or a typed one the app copied
   * into Santé at the same second, would otherwise come back with the next sync.
   */
  async deleteWeight(userId: string, id: string): Promise<void> {
    const entry = await this.prisma.weightEntry.findFirst({ where: { id, userId }, select: { measuredAt: true } });
    if (entry === null) throw new NotFoundException('weight_not_found');

    await this.prisma.$transaction([
      this.prisma.weightEntry.delete({ where: { id } }),
      this.prisma.weightTombstone.upsert({
        where: { userId_measuredAt: { userId, measuredAt: entry.measuredAt } },
        update: {},
        create: { userId, measuredAt: entry.measuredAt },
      }),
    ]);
    await this.refreshProfileWeight(userId);
  }

  /** The budget is computed from the profile, so it has to follow the scale. */
  private async refreshProfileWeight(userId: string): Promise<void> {
    const latest = await this.prisma.weightEntry.findFirst({
      where: { userId },
      orderBy: { measuredAt: 'desc' },
      select: { kg: true },
    });
    if (!latest) return;

    await this.prisma.profile.updateMany({
      where: { userId },
      data: { weightKg: latest.kg },
    });
  }
}
