import {
  BadRequestException,
  Body,
  Controller,
  Headers,
  HttpCode,
  Post,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { z } from 'zod';
import { timingSafeEqual } from 'node:crypto';
import { PrismaService } from '../prisma/prisma.service';
import { Public } from '../auth/public.decorator';

/** The slice of the RevenueCat webhook that decides whether someone is paying. */
const eventSchema = z.object({
  event: z.object({
    type: z.string(),
    app_user_id: z.string().min(1),
    product_id: z.string().optional(),
    expiration_at_ms: z.number().optional().nullable(),
  }),
});

const ENTITLING = new Set([
  'INITIAL_PURCHASE',
  'RENEWAL',
  'UNCANCELLATION',
  'PRODUCT_CHANGE',
  'SUBSCRIPTION_EXTENDED',
]);

const REVOKING = new Set(['EXPIRATION', 'REFUND', 'SUBSCRIPTION_PAUSED']);

@Controller('billing')
export class BillingController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
  ) {}

  @Public()
  @Post('webhook')
  @HttpCode(200)
  async webhook(
    @Headers('authorization') authorization: string | undefined,
    @Body() body: unknown,
  ): Promise<{ handled: boolean }> {
    this.assertAuthentic(authorization);

    const parsed = eventSchema.safeParse(body);
    if (!parsed.success) throw new BadRequestException('invalid_body');

    const {
      type,
      app_user_id: userId,
      product_id: productId,
      expiration_at_ms: expiresAtMs,
    } = parsed.data.event;

    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    // An event for someone we do not know is not an error on their side.
    if (!user) return { handled: false };

    if (ENTITLING.has(type)) {
      await this.grant(userId, productId ?? 'unknown', expiresAtMs ?? null);
      return { handled: true };
    }

    if (REVOKING.has(type)) {
      await this.revoke(userId);
      return { handled: true };
    }

    return { handled: false };
  }

  private assertAuthentic(authorization: string | undefined): void {
    const expected = this.config.get<string>('REVENUECAT_WEBHOOK_SECRET', '');

    if (expected === '') {
      // An unsigned webhook that grants paid tiers is an open door, so it is
      // only tolerated outside production.
      if (this.config.get<string>('NODE_ENV') === 'production') {
        throw new UnauthorizedException('webhook_secret_not_configured');
      }
      return;
    }

    const given = authorization ?? '';
    const a = Buffer.from(given);
    const b = Buffer.from(expected);
    if (a.length !== b.length || !timingSafeEqual(a, b)) {
      throw new UnauthorizedException('invalid_signature');
    }
  }

  private async grant(userId: string, productId: string, expiresAtMs: number | null): Promise<void> {
    const expiresAt = expiresAtMs === null ? null : new Date(expiresAtMs);

    await this.prisma.$transaction([
      this.prisma.user.update({ where: { id: userId }, data: { tier: 'PAID' } }),
      this.prisma.subscription.upsert({
        where: { userId },
        update: { provider: 'revenuecat', status: productId, expiresAt },
        create: { userId, provider: 'revenuecat', status: productId, expiresAt },
      }),
    ]);
  }

  private async revoke(userId: string): Promise<void> {
    await this.prisma.$transaction([
      this.prisma.user.update({ where: { id: userId }, data: { tier: 'FREE' } }),
      this.prisma.subscription.updateMany({ where: { userId }, data: { status: 'expired' } }),
    ]);
  }
}
