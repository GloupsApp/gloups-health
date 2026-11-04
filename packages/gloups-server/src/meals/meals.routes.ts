import { Effect } from 'effect';
import { BadRequestException, NotFoundException } from '../http/errors';
import { randomBytes } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { rename, rm, stat } from 'node:fs/promises';
import { streamFile } from '../http/files';
import sharp from 'sharp';
import { z } from 'zod';
import { favoriteLineSchema, mealTypeSchema } from '@mioum/contracts';
import type { MealsService } from './meals.service';
import type { PhotoStorageService } from '../analysis/photo-storage.service';
import { THUMBNAIL_WIDTHS } from '../analysis/photo-storage.service';
import type { RouteRegistrar } from '../http/router';

const correctSchema = z.object({ text: z.string().min(2).max(300) });

const swapSchema = z.object({ name: z.string().min(1).max(80) });

const resizeSchema = z.object({
  quantity: z.number().positive().max(10000),
  /** Given to say the same portion in other words, not to change it. */
  unit: z.string().min(1).max(24).optional(),
});

const requestIdSchema = z.string().min(8).max(64).optional();

const repeatSchema = z
  .object({ requestId: requestIdSchema, mealType: mealTypeSchema.optional() })
  .optional();

const createSchema = z.object({
  requestId: requestIdSchema,
  title: z.string().min(1).max(80).optional(),
  eatenAt: z.coerce.date().optional(),
  mealType: mealTypeSchema.optional(),
  items: z.array(favoriteLineSchema).min(1).max(20),
});

const splitSchema = z.object({ itemIds: z.array(z.string().min(1)).min(1).max(20) });

const scaleSchema = z.object({ size: z.enum(['smaller', 'asIs', 'larger']) });

const cookingSchema = z.object({ fat: z.boolean() });

const eatenSchema = z.object({ share: z.enum(['all', 'quarterLeft', 'halfLeft', 'mostLeft']) });

const addItemsSchema = z.union([
  z.object({ text: z.string().min(2).max(200) }),
  z.object({ items: z.array(favoriteLineSchema).min(1).max(10) }),
]);

const patchSchema = z
  .object({
    mealType: mealTypeSchema.optional(),
    title: z.string().min(1).max(80).optional(),
    eatenAt: z.coerce.date().optional(),
  })
  .refine(
    (patch) => patch.mealType !== undefined || patch.title !== undefined || patch.eatenAt !== undefined,
    { message: 'empty_patch' },
  );

export function registerMealsRoutes(
  routes: RouteRegistrar,
  meals: MealsService,
  photos: PhotoStorageService,
): void {
  const send = Effect.fn('sendMealPhoto')(function* (
    userId: string,
    mealId: string,
    photoId: string | undefined,
    width: string | undefined,
  ) {
    if (width !== undefined && !THUMBNAIL_WIDTHS.includes(width)) {
      return yield* Effect.fail(new BadRequestException('invalid_width'));
    }
    const key = yield* meals.photoKey(userId, mealId, photoId);
    if (key === null) return yield* Effect.fail(new NotFoundException('no_photo'));

    const original = photos.pathFor(key);
    const path = width === undefined ? original : `${original}.w${width}.jpg`;
    const exists = yield* Effect.tryPromise(() => stat(path)).pipe(
      Effect.as(true),
      Effect.orElseSucceed(() => false),
    );
    if (!exists) {
      if (path === original) return yield* Effect.fail(new NotFoundException('photo_missing'));
      // Written aside and moved, so a reader never opens a half-written copy.
      const part = `${path}.${randomBytes(4).toString('hex')}.part`;
      yield* Effect.tryPromise({
        try: async () => {
          await sharp(original)
            .rotate()
            .resize({ width: Number(width), withoutEnlargement: true })
            .jpeg({ quality: 80, mozjpeg: true })
            .toFile(part);
          await rename(part, path);
        },
        catch: () => new NotFoundException('photo_missing'),
      }).pipe(
        Effect.tapError(() => Effect.tryPromise(() => rm(part, { force: true })).pipe(Effect.ignore)),
      );
    }

    return streamFile(createReadStream(path), {
      'content-type': 'image/jpeg',
      'cache-control':
        width === undefined ? 'private, max-age=86400' : 'private, max-age=31536000, immutable',
    });
  });

  routes.authenticated('GET', '/meals/frequent', ({ userId }) => {
    return meals.frequent(userId);
  });

  routes.authenticated(
    'POST',
    '/meals',
    ({ userId, body }) => {
      const parsed = createSchema.safeParse(body);
      if (!parsed.success) return Effect.fail(new BadRequestException('invalid_body'));
      return meals.create(userId, parsed.data);
    },
    { body: true },
  );

  routes.authenticated(
    'POST',
    '/meals/:id/repeat',
    ({ userId, param, body }) => {
      const id = param('id');
      const parsed = repeatSchema.safeParse(body);
      return meals.repeat(
        userId,
        id,
        new Date(),
        parsed.success ? parsed.data?.requestId : undefined,
        parsed.success ? parsed.data?.mealType : undefined,
      );
    },
    { body: true },
  );

  /**
   * Streamed from disk rather than inlined in the meal: a journal of ten meals
   * would otherwise carry ten images in one JSON payload.
   */
  /** The first photo, which is the one a thumbnail asks for. */
  routes.authenticated('GET', '/meals/:id/photo', ({ userId, param, query: searchParam }) => {
    const id = param('id');
    const width = searchParam('w');
    return send(userId, id, undefined, width);
  });

  /** One photo of an occasion noted in several goes. */
  routes.authenticated('GET', '/meals/:id/photos/:photoId', ({ userId, param, query: searchParam }) => {
    const id = param('id');
    const photoId = param('photoId');
    const width = searchParam('w');
    return send(userId, id, photoId, width);
  });

  routes.authenticated('GET', '/meals/:id', ({ userId, param }) => {
    const id = param('id');
    return meals.get(userId, id);
  });

  routes.authenticated(
    'PATCH',
    '/meals/:id',
    ({ userId, param, body }) => {
      const id = param('id');
      const parsed = patchSchema.safeParse(body);
      if (!parsed.success) return Effect.fail(new BadRequestException('invalid_body'));
      return meals.update(userId, id, parsed.data);
    },
    { body: true },
  );

  routes.authenticated(
    'DELETE',
    '/meals/:id',
    ({ userId, param }) => {
      const id = param('id');
      return meals.remove(userId, id);
    },
    { status: 204 },
  );

  routes.authenticated(
    'POST',
    '/meals/:id/items/:itemId/swap',
    ({ userId, param, body }) => {
      const id = param('id');
      const itemId = param('itemId');
      const parsed = swapSchema.safeParse(body);
      if (!parsed.success) return Effect.fail(new BadRequestException('invalid_body'));
      return meals.swapItem(userId, id, itemId, parsed.data.name);
    },
    { body: true },
  );

  routes.authenticated('POST', '/meals/:id/items/:itemId/confirm', ({ userId, param }) => {
    const id = param('id');
    const itemId = param('itemId');
    return meals.confirmItem(userId, id, itemId);
  });

  routes.authenticated(
    'PATCH',
    '/meals/:id/items/:itemId',
    ({ userId, param, body }) => {
      const id = param('id');
      const itemId = param('itemId');
      const parsed = resizeSchema.safeParse(body);
      if (!parsed.success) return Effect.fail(new BadRequestException('invalid_body'));
      return meals.resize(userId, id, itemId, parsed.data.quantity, parsed.data.unit);
    },
    { body: true },
  );

  routes.authenticated(
    'POST',
    '/meals/:id/items',
    ({ userId, param, body }) => {
      const id = param('id');
      const parsed = addItemsSchema.safeParse(body);
      if (!parsed.success) return Effect.fail(new BadRequestException('invalid_body'));
      return meals.addItems(userId, id, parsed.data);
    },
    { body: true },
  );

  routes.authenticated('DELETE', '/meals/:id/items/:itemId', ({ userId, param }) => {
    const id = param('id');
    const itemId = param('itemId');
    return meals.removeItem(userId, id, itemId);
  });

  routes.authenticated(
    'POST',
    '/meals/:id/scale',
    ({ userId, param, body }) => {
      const id = param('id');
      const parsed = scaleSchema.safeParse(body);
      if (!parsed.success) return Effect.fail(new BadRequestException('invalid_body'));
      return meals.rescale(userId, id, parsed.data.size);
    },
    { body: true },
  );

  routes.authenticated(
    'POST',
    '/meals/:id/cooking',
    ({ userId, param, body }) => {
      const id = param('id');
      const parsed = cookingSchema.safeParse(body);
      if (!parsed.success) return Effect.fail(new BadRequestException('invalid_body'));
      return meals.confirmCooking(userId, id, parsed.data.fat);
    },
    { body: true },
  );

  routes.authenticated(
    'POST',
    '/meals/:id/eaten',
    ({ userId, param, body }) => {
      const id = param('id');
      const parsed = eatenSchema.safeParse(body);
      if (!parsed.success) return Effect.fail(new BadRequestException('invalid_body'));
      return meals.setEatenShare(userId, id, parsed.data.share);
    },
    { body: true },
  );

  routes.authenticated(
    'POST',
    '/meals/:id/split',
    ({ userId, param, body }) => {
      const id = param('id');
      const parsed = splitSchema.safeParse(body);
      if (!parsed.success) return Effect.fail(new BadRequestException('invalid_body'));
      return meals.split(userId, id, parsed.data.itemIds);
    },
    { body: true },
  );

  routes.authenticated(
    'POST',
    '/meals/:id/correct',
    ({ userId, param, body }) => {
      const id = param('id');
      const parsed = correctSchema.safeParse(body);
      if (!parsed.success) return Effect.fail(new BadRequestException('invalid_body'));
      return meals.correct(userId, id, parsed.data.text);
    },
    { body: true },
  );
}
