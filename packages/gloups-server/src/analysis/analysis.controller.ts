import { BadRequestException, Body, Controller, Post } from '@nestjs/common';
import { z } from 'zod';
import { CurrentUser } from '../auth/current-user.decorator';
import { AnalysisService, type AnalysisResult } from './analysis.service';

const analyseTextSchema = z.object({
  requestId: z.string().min(8).max(64).optional(),
  text: z.string().min(2).max(1000),
  eatenAt: z.coerce.date().optional(),
  source: z.enum(['text', 'voice']).default('text'),
});

@Controller('analysis')
export class AnalysisController {
  constructor(private readonly analysis: AnalysisService) {}

  @Post('text')
  async analyseText(
    @CurrentUser() userId: string,
    @Body() body: unknown,
  ): Promise<AnalysisResult> {
    const parsed = analyseTextSchema.safeParse(body);
    if (!parsed.success) throw new BadRequestException('invalid_body');

    return this.analysis.analyseText({
      userId,
      requestId: parsed.data.requestId,
      text: parsed.data.text,
      eatenAt: parsed.data.eatenAt ?? new Date(),
      source: parsed.data.source,
    });
  }
}
