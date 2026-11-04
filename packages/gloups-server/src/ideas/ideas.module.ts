import { BadRequestException, Body, Controller, Module, Post, Res } from '@nestjs/common';
import type { Response } from 'express';
import { isoDateSchema, mealTypeSchema } from '@mioum/contracts';
import { z } from 'zod';
import { CurrentUser } from '../auth/current-user.decorator';
import { AiModule } from '../ai/ai.module';
import { DaysModule } from '../days/days.module';
import { PrismaModule } from '../prisma/prisma.module';
import { QuotaService } from '../quota/quota.service';
import { IdeasService } from './ideas.service';

const askSchema = z.object({
  date: isoDateSchema,
  mealType: mealTypeSchema,
});

/** What to eat for a slot nobody has decided yet. */
@Controller('ideas')
export class IdeasController {
  constructor(private readonly ideas: IdeasService) {}

  /**
   * Server-sent events rather than one response: three meals take the better
   * part of a minute to write, and a sheet that shows the first after a few
   * seconds is a different thing from a spinner.
   */
  @Post()
  async suggest(
    @CurrentUser() userId: string,
    @Body() body: unknown,
    @Res() response: Response,
  ): Promise<void> {
    const parsed = askSchema.safeParse(body);
    if (!parsed.success) throw new BadRequestException('invalid_body');

    response.writeHead(200, {
      'content-type': 'text/event-stream',
      'cache-control': 'no-cache, no-transform',
      connection: 'keep-alive',
    });

    response.flushHeaders();
    // The model thinks before its first idea, and iOS drops a request that
    // has heard nothing for sixty seconds.
    const heartbeat = setInterval(() => response.write(': still thinking\n\n'), 15_000);

    try {
      for await (const event of this.ideas.stream(userId, parsed.data.mealType, parsed.data.date)) {
        response.write(`event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`);
      }
    } catch (error) {
      const code = (error as { response?: { code?: string } }).response?.code ?? 'stream_failed';
      response.write(`event: error\ndata: ${JSON.stringify({ code })}\n\n`);
    } finally {
      clearInterval(heartbeat);
      response.end();
    }
  }
}

@Module({
  imports: [PrismaModule, AiModule, DaysModule],
  controllers: [IdeasController],
  providers: [IdeasService, QuotaService],
})
export class IdeasModule {}
