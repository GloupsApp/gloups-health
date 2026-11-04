import { BadRequestException, Body, Controller, Delete, Get, HttpCode, Param, Post, Res } from '@nestjs/common';
import type { Response } from 'express';
import { z } from 'zod';
import { CurrentUser } from '../auth/current-user.decorator';
import type { CoachPlate, Lever } from '@mioum/contracts';
import { CoachService, type CoachMeal } from './coach.service';
import { QuotaService, type QuotaState } from '../quota/quota.service';

const askSchema = z.object({ text: z.string().min(2).max(500) });

@Controller('coach')
export class CoachController {
  constructor(
    private readonly coach: CoachService,
    private readonly quota: QuotaService,
  ) {}

  @Get('messages')
  async history(
    @CurrentUser() userId: string,
  ): Promise<{
    messages: { id: string; role: string; content: string; createdAt: Date; meals: CoachMeal[]; plate: CoachPlate | null }[];
    lever: Lever | null;
    quota: QuotaState;
  }> {
    const [messages, lever, quota] = await Promise.all([
      this.coach.history(userId),
      this.coach.lever(userId),
      this.quota.peekCoach(userId),
    ]);
    return { messages, lever, quota };
  }

  @Delete('messages')
  @HttpCode(204)
  async clear(@CurrentUser() userId: string): Promise<void> {
    await this.coach.clear(userId);
  }

  /** Notes the plate an answer portioned out, through the same analysis as a typed meal. */
  @Post('messages/:id/plate')
  async notePlate(@CurrentUser() userId: string, @Param('id') id: string): Promise<{ meal: CoachMeal }> {
    return { meal: await this.coach.notePlate(userId, id) };
  }

  /** Server-sent events: the answer is read as it is written. */
  @Post('messages')
  async ask(
    @CurrentUser() userId: string,
    @Body() body: unknown,
    @Res() response: Response,
  ): Promise<void> {
    const parsed = askSchema.safeParse(body);
    if (!parsed.success) throw new BadRequestException('invalid_body');

    const turn = this.coach.ask(userId, parsed.data.text);

    // Drawing the first word before the head goes out keeps a spent quota or a
    // model that will not answer a plain HTTP error, rather than a failure
    // buried in an event the client has to be told about twice.
    let step = await turn.next();

    response.writeHead(200, {
      'content-type': 'text/event-stream',
      'cache-control': 'no-cache, no-transform',
      connection: 'keep-alive',
    });

    try {
      while (step.done !== true) {
        // Words said on the way to a tool are taken back before the answer, and
        // the tool itself is named so the phone can say what is happening.
        response.write(
          step.value === null
            ? 'event: reset\ndata: {}\n\n'
            : typeof step.value === 'string'
              ? `event: delta\ndata: ${JSON.stringify({ text: step.value })}\n\n`
              : `event: status\ndata: ${JSON.stringify(step.value)}\n\n`,
        );
        step = await turn.next();
      }
      response.write(`event: done\ndata: ${JSON.stringify(step.value)}\n\n`);
    } catch {
      response.write(`event: error\ndata: ${JSON.stringify({ code: 'stream_failed' })}\n\n`);
    } finally {
      response.end();
    }
  }
}
