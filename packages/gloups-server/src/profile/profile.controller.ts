import { BadRequestException, Body, Controller, Delete, Get, HttpCode, Put, Res } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { Response } from 'express';
import { z } from 'zod';
import {
  ADULT_AGE,
  activityLevelSchema,
  dayKey,
  goalSchema,
  kitchenSchema,
  lowestHealthyKg,
  sexSchema,
  timeZoneSchema,
  type Kitchen,
} from '@mioum/contracts';
import { readKitchen } from './kitchen';
import { readExport } from './export';
import { CurrentUser } from '../auth/current-user.decorator';
import { ProfileService, type ProfileView } from './profile.service';
import { QuotaService, type QuotaState } from '../quota/quota.service';
import { PrismaService } from '../prisma/prisma.service';
import { PhotoStorageService } from '../analysis/photo-storage.service';

const profileSchema = z.object({
  sex: sexSchema,
  birthYear: z.number().int().min(1920).max(new Date().getFullYear() - ADULT_AGE),
  heightCm: z.number().int().min(100).max(250),
  weightKg: z.number().min(30).max(400),
  activityLevel: activityLevelSchema,
  goal: goalSchema,
  rateKgPerWeek: z.number().min(0).max(1.5),
  targetWeightKg: z.number().min(30).max(400).nullable().default(null),
  /** IANA zone from the phone, so a day starts at the person's midnight. */
  timeZone: timeZoneSchema.default('Europe/Paris'),
  expecting: z.boolean().default(false),
  /** Meals usually gone without; at least one of the three is always eaten. */
  skippedMoments: z.array(z.enum(['breakfast', 'lunch', 'dinner'])).max(2).default([]),
});

export interface MeView {
  tier: 'free' | 'paid';
  profile: ProfileView | null;
  analyses: QuotaState;
  coach: QuotaState;
  kitchen: Kitchen;
}

@Controller()
export class ProfileController {
  constructor(
    private readonly profile: ProfileService,
    private readonly quota: QuotaService,
    private readonly prisma: PrismaService,
    private readonly photos: PhotoStorageService,
  ) {}

  @Get('me')
  async me(@CurrentUser() userId: string): Promise<MeView> {
    const [user, profile, analyses, coach, kitchen] = await Promise.all([
      this.prisma.user.findUniqueOrThrow({ where: { id: userId } }),
      this.profile.get(userId),
      this.quota.peek(userId),
      this.quota.peekCoach(userId),
      readKitchen(this.prisma, userId),
    ]);

    return {
      tier: user.tier === 'PAID' ? 'paid' : 'free',
      profile,
      analyses,
      coach,
      kitchen,
    };
  }

  /** A copy of everything kept, to keep or take elsewhere. Heavy to build, so counted per person. */
  @Get('me/export')
  @Throttle({ long: { ttl: 3_600_000, limit: 3, getTracker: (request) => request.userId } })
  async export(
    @CurrentUser() userId: string,
    @Res({ passthrough: true }) response: Response,
  ) {
    const data = await readExport(this.prisma, userId);
    const day = dayKey(data.exportedAt, data.profile?.timeZone ?? 'Europe/Paris');
    response.setHeader('content-disposition', `attachment; filename="mioum-export-${day}.json"`);
    response.setHeader('cache-control', 'no-store');
    return data;
  }

  /**
   * Everything, at once: the row cascades to meals, weights and tokens, and
   * the photos go with it. Files first, so a failure there still leaves a
   * person whose deletion can be asked for again.
   */
  @Delete('me')
  @HttpCode(204)
  async forget(@CurrentUser() userId: string): Promise<void> {
    await this.photos.removeAll(userId);
    await this.prisma.user.delete({ where: { id: userId } });
  }

  @Put('kitchen')
  async kitchen(@CurrentUser() userId: string, @Body() body: unknown): Promise<Kitchen> {
    const parsed = kitchenSchema.safeParse(body);
    if (!parsed.success) throw new BadRequestException('invalid_body');
    const kitchen = {
      ...parsed.data,
      equipment: [...new Set(parsed.data.equipment)],
      allergies: [...new Set(parsed.data.allergies)],
      dislikes: parsed.data.dislikes.trim(),
      pantry: [...new Set(parsed.data.pantry.map((one) => one.toLowerCase()))],
    };
    await this.prisma.user.update({ where: { id: userId }, data: kitchen });
    return kitchen;
  }

  @Put('profile')
  async save(@CurrentUser() userId: string, @Body() body: unknown): Promise<ProfileView> {
    const parsed = profileSchema.safeParse(body);
    if (!parsed.success) throw new BadRequestException('invalid_body');
    // Losing weight from an already low weight, or towards one, is not a goal
    // this app will compute a deficit for.
    const floor = lowestHealthyKg(parsed.data.heightCm);
    if (
      parsed.data.goal === 'lose' &&
      (parsed.data.weightKg < floor || (parsed.data.targetWeightKg !== null && parsed.data.targetWeightKg < floor))
    ) {
      throw new BadRequestException('underweight');
    }
    // A pregnancy or a baby at the breast needs more, never less.
    if (parsed.data.goal === 'lose' && parsed.data.expecting) {
      throw new BadRequestException('expecting');
    }
    return this.profile.save(userId, parsed.data);
  }
}
