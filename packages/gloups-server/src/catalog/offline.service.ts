import { Injectable, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createReadStream } from 'node:fs';
import { readFile, stat } from 'node:fs/promises';
import { resolve } from 'node:path';
import type { Readable } from 'node:stream';

export interface OfflineManifest {
  /** Changes whenever a new catalogue is built; the phone compares it to its own. */
  version: string;
  products: number;
  bytes: number;
  /** The size once inflated, which is what a phone writes to disk. */
  plainBytes?: number;
  country: string;
  /** What changed since the build before, for a phone that holds that one. */
  delta: { from: string; bytes: number } | null;
}

const FILE = 'catalog-fr.sqlite.gz';
const DELTA = 'catalog-fr.delta.json.gz';
const MANIFEST = 'catalog-fr.json';

/**
 * The French catalogue as one downloadable file, built by scripts/build-offline-catalog.
 * The phone opens it as a SQLite database and never asks the server again.
 */
@Injectable()
export class OfflineCatalogService {
  constructor(private readonly config: ConfigService) {}

  private path(name = FILE): string {
    return resolve(this.config.get<string>('MIOUM_CATALOG_DIR', '.catalog'), name);
  }

  /** Written by the build alongside the file, so the two can never disagree. */
  async manifest(): Promise<OfflineManifest> {
    try {
      return JSON.parse(await readFile(this.path(MANIFEST), 'utf8')) as OfflineManifest;
    } catch {
      throw new NotFoundException('catalog_not_built');
    }
  }

  async stream(): Promise<Readable> {
    await this.info();
    return createReadStream(this.path());
  }

  async streamDelta(): Promise<Readable> {
    try {
      await stat(this.path(DELTA));
    } catch {
      throw new NotFoundException('delta_not_built');
    }
    return createReadStream(this.path(DELTA));
  }

  private async info() {
    try {
      return await stat(this.path());
    } catch {
      throw new NotFoundException('catalog_not_built');
    }
  }
}
