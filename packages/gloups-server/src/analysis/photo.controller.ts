import {
  BadRequestException,
  Body,
  Controller,
  ForbiddenException,
  Logger,
  Post,
  Res,
  ServiceUnavailableException,
} from '@nestjs/common';
import type { Meal } from '@mioum/contracts';
import type { Response } from 'express';
import { z } from 'zod';
import { CurrentUser } from '../auth/current-user.decorator';
import { PhotoAnalysisService } from './photo-analysis.service';

const MAX_IMAGE_BYTES = 4 * 1024 * 1024;

const analysePhotoSchema = z.object({
  requestId: z.string().min(8).max(64).optional(),
  image: z.string().min(64),
  mediaType: z.enum(['image/jpeg', 'image/png', 'image/webp']).default('image/jpeg'),
  eatenAt: z.coerce.date().optional(),
  note: z.string().max(300).optional(),
  /** What the depth sensor measured, when the phone has one. */
  depth: z
    .object({ distanceCm: z.number().positive().max(300), frameWidthCm: z.number().positive().max(200) })
    .optional(),
});

@Controller('analysis')
export class PhotoController {
  private readonly logger = new Logger(PhotoController.name);

  constructor(private readonly photos: PhotoAnalysisService) {}

  /**
   * The replay path for meals that were queued offline: nobody is watching, so
   * there is no point streaming.
   */
  @Post('photo-blocking')
  async analysePhotoBlocking(
    @CurrentUser() userId: string,
    @Body() body: unknown,
  ): Promise<{ meal: Meal }> {
    const parsed = analysePhotoSchema.safeParse(body);
    if (!parsed.success) throw new BadRequestException('invalid_body');

    const image = this.decode(parsed.data.image);

    for await (const event of this.photos.analyse({
      userId,
      image,
      mediaType: parsed.data.mediaType,
      eatenAt: parsed.data.eatenAt ?? new Date(),
      note: parsed.data.note,
      depth: parsed.data.depth,
      requestId: parsed.data.requestId,
    })) {
      if (event.type === 'done') return { meal: event.meal };
      // Same codes as the streaming path, so a replay fails the way a live
      // analysis would rather than looking like a malformed request.
      if (event.type === 'error') {
        if (event.code === 'quota_exhausted') throw new ForbiddenException({ code: event.code });
        if (event.code === 'no_food') throw new BadRequestException({ code: event.code });
        throw new ServiceUnavailableException({ code: event.code });
      }
    }

    throw new BadRequestException('analysis_failed');
  }

  /**
   * Server-sent events rather than a single response: the waiting screen shows
   * each food as it is recognised, which is what makes eight seconds bearable.
   */
  @Post('photo')
  async analysePhoto(
    @CurrentUser() userId: string,
    @Body() body: unknown,
    @Res() response: Response,
  ): Promise<void> {
    const parsed = analysePhotoSchema.safeParse(body);
    if (!parsed.success) throw new BadRequestException('invalid_body');

    const image = this.decode(parsed.data.image);

    response.writeHead(200, {
      'content-type': 'text/event-stream',
      'cache-control': 'no-cache, no-transform',
      connection: 'keep-alive',
    });

    const started = Date.now();
    let firstItem: number | null = null;
    try {
      for await (const event of this.photos.analyse({
        userId,
        image,
        mediaType: parsed.data.mediaType,
        eatenAt: parsed.data.eatenAt ?? new Date(),
        note: parsed.data.note,
        depth: parsed.data.depth,
        requestId: parsed.data.requestId,
      })) {
        if (event.type === 'item' && firstItem === null) firstItem = Date.now() - started;
        if (event.type === 'done') {
          // Where a scan spends its seconds; the model's own share is in AiSpend.
          this.logger.log(`photo: first item ${firstItem ?? '-'} ms, done ${Date.now() - started} ms`);
        }
        response.write(`event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`);
      }
    } catch {
      response.write(`event: error\ndata: ${JSON.stringify({ code: 'stream_failed' })}\n\n`);
    } finally {
      response.end();
    }
  }

  private decode(base64: string): Buffer {
    const image = Buffer.from(base64, 'base64');
    if (image.byteLength === 0) throw new BadRequestException('invalid_image');
    if (image.byteLength > MAX_IMAGE_BYTES) throw new BadRequestException('image_too_large');
    return image;
  }
}
