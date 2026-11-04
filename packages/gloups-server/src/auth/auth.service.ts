import { ConflictException, Injectable, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import { randomBytes, createHash } from 'node:crypto';
import { RECOVERY_ALPHABET, RECOVERY_CODE_LENGTH } from '@mioum/contracts';
import { PrismaService } from '../prisma/prisma.service';

export interface TokenPair {
  accessToken: string;
  refreshToken: string;
}

function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwt: JwtService,
    private readonly config: ConfigService,
  ) {}

  async signInAnonymously(installationId: string): Promise<TokenPair & { userId: string }> {
    const user = await this.prisma.user.upsert({
      where: { installationId },
      update: {},
      create: { installationId },
    });
    const tokens = await this.issueTokens(user.id);
    return { ...tokens, userId: user.id };
  }

  async issueTokens(userId: string): Promise<TokenPair> {
    const accessToken = await this.jwt.signAsync(
      { sub: userId },
      { expiresIn: Number(this.config.get<string>('JWT_ACCESS_TTL_SECONDS', '900')) },
    );

    const refreshToken = randomBytes(48).toString('base64url');
    const days = Number(this.config.get<string>('REFRESH_TTL_DAYS', '60'));
    await this.prisma.refreshToken.create({
      data: {
        userId,
        tokenHash: hashToken(refreshToken),
        expiresAt: new Date(Date.now() + days * 24 * 60 * 60 * 1000),
      },
    });

    return { accessToken, refreshToken };
  }

  /** Refresh tokens are single use: the old one is revoked as the new one is issued. */
  async rotate(refreshToken: string): Promise<TokenPair> {
    const stored = await this.prisma.refreshToken.findUnique({
      where: { tokenHash: hashToken(refreshToken) },
    });

    if (!stored || stored.revokedAt !== null || stored.expiresAt < new Date()) {
      throw new UnauthorizedException('invalid_refresh_token');
    }

    await this.prisma.refreshToken.update({
      where: { id: stored.id },
      data: { revokedAt: new Date() },
    });

    return this.issueTokens(stored.userId);
  }

  /**
   * A fresh code, which replaces any earlier one. Sixty bits drawn at random,
   * so a plain sha256 is enough to keep it out of reach of a leaked database.
   */
  async createRecoveryCode(userId: string): Promise<string> {
    const code = Array.from(randomBytes(RECOVERY_CODE_LENGTH), (byte) => RECOVERY_ALPHABET[byte & 31]).join('');
    await this.prisma.user.update({
      where: { id: userId },
      data: { recoveryCodeHash: hashToken(code), recoveryCodeAt: new Date() },
    });
    return code.match(/.{4}/g)!.join('-');
  }

  /**
   * Moves the account the code names onto this installation. The old phone
   * loses its refresh tokens, the code is spent, and the empty account this
   * phone made at first launch goes, unless something was already noted in it.
   * The code is found by its hash: a lookup leaks nothing an attacker could
   * steer, since a hash prefix cannot be aimed.
   */
  async recover(code: string, installationId: string): Promise<TokenPair & { userId: string }> {
    const hash = hashToken(code);
    const userId = await this.prisma.$transaction(async (tx) => {
      const owner = await tx.user.findUnique({ where: { recoveryCodeHash: hash }, select: { id: true } });
      if (owner === null) throw new UnauthorizedException('invalid_recovery_code');

      const here = await tx.user.findUnique({
        where: { installationId },
        select: { id: true, _count: { select: { meals: true, weightEntries: true } } },
      });
      if (here !== null && here.id !== owner.id) {
        if (here._count.meals > 0 || here._count.weightEntries > 0) {
          throw new ConflictException({
            code: 'installation_in_use',
            message: 'Ce téléphone a déjà ses propres repas ou pesées: efface ses données avant de récupérer ton compte.',
          });
        }
        await tx.user.delete({ where: { id: here.id } });
      }

      // Spent in the same statement that checks it, so two phones racing on one code cannot both win.
      const { count } = await tx.user.updateMany({
        where: { id: owner.id, recoveryCodeHash: hash },
        data: { installationId, recoveryCodeHash: null, recoveryCodeAt: null },
      });
      if (count === 0) throw new UnauthorizedException('invalid_recovery_code');
      await tx.refreshToken.updateMany({
        where: { userId: owner.id, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      return owner.id;
    });

    return { ...(await this.issueTokens(userId)), userId };
  }

  async verifyAccessToken(token: string): Promise<string> {
    try {
      const payload = await this.jwt.verifyAsync<{ sub: string }>(token);
      return payload.sub;
    } catch {
      throw new UnauthorizedException('invalid_access_token');
    }
  }
}
