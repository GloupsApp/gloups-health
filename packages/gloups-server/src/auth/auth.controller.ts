import { BadRequestException, Body, Controller, Post } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { z } from 'zod';
import { recoverSchema, type RecoveryCode } from '@mioum/contracts';
import { AuthService, type TokenPair } from './auth.service';
import { CurrentUser } from './current-user.decorator';
import { Public } from './public.decorator';

const anonymousSchema = z.object({ installationId: z.string().min(8).max(128) });
const refreshSchema = z.object({ refreshToken: z.string().min(16) });

@Controller('auth')
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  @Public()
  @Throttle({ short: { ttl: 60_000, limit: 5 } })
  @Post('anonymous')
  async anonymous(@Body() body: unknown): Promise<TokenPair & { userId: string }> {
    const parsed = anonymousSchema.safeParse(body);
    if (!parsed.success) throw new BadRequestException('invalid_body');
    return this.auth.signInAnonymously(parsed.data.installationId);
  }

  /** Unauthenticated and guessable in principle, so held far tighter than sign-in. */
  @Public()
  @Throttle({ short: { ttl: 60_000, limit: 5 }, long: { ttl: 3_600_000, limit: 20 } })
  @Post('recover')
  async recover(@Body() body: unknown): Promise<TokenPair & { userId: string }> {
    const parsed = recoverSchema.safeParse(body);
    if (!parsed.success) throw new BadRequestException('invalid_body');
    return this.auth.recover(parsed.data.code, parsed.data.installationId);
  }

  @Public()
  @Post('refresh')
  async refresh(@Body() body: unknown): Promise<TokenPair> {
    const parsed = refreshSchema.safeParse(body);
    if (!parsed.success) throw new BadRequestException('invalid_body');
    return this.auth.rotate(parsed.data.refreshToken);
  }
}

@Controller('me')
export class RecoveryCodeController {
  constructor(private readonly auth: AuthService) {}

  @Post('recovery-code')
  async create(@CurrentUser() userId: string): Promise<RecoveryCode> {
    return { code: await this.auth.createRecoveryCode(userId) };
  }
}
