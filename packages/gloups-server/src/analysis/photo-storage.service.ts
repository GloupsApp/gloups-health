import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { randomBytes } from 'node:crypto';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';

/** The widths a list card or a meal header asks for; anything else would fill the disk. */
export const THUMBNAIL_WIDTHS = ['160', '480'];

/**
 * Photos live behind an opaque key. Locally that is a file on disk; in
 * production the same key addresses an S3 object, and only this class changes.
 */
@Injectable()
export class PhotoStorageService {
  constructor(private readonly config: ConfigService) {}

  private root(): string {
    return resolve(this.config.get<string>('MIOUM_PHOTO_DIR', '.photos'));
  }

  async save(userId: string, image: Buffer, extension = 'jpg'): Promise<string> {
    const key = join(userId, `${Date.now()}-${randomBytes(6).toString('hex')}.${extension}`);
    const target = join(this.root(), key);
    await mkdir(dirname(target), { recursive: true });
    await writeFile(target, image);
    return key;
  }

  pathFor(key: string): string {
    return join(this.root(), key);
  }

  /** Best effort: a file already gone is the outcome wanted. Its smaller copies go with it. */
  async remove(key: string): Promise<void> {
    const path = this.pathFor(key);
    await Promise.all(
      [path, ...THUMBNAIL_WIDTHS.map((width) => `${path}.w${width}.jpg`)].map((one) => rm(one, { force: true })),
    );
  }

  /** Everything this person ever photographed. */
  async removeAll(userId: string): Promise<void> {
    await rm(join(this.root(), userId), { recursive: true, force: true });
  }
}
