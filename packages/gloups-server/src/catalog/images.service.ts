import { Effect } from 'effect';
import { NotFoundException } from '../http/errors';
import { Logger } from '../logger';
import { ConfigService } from '../config';
import { createReadStream } from 'node:fs';
import { mkdir, readFile, rename, stat, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import type { Readable } from 'node:stream';
import type { Database } from '../db/database';

const FETCH_TIMEOUT_MS = 20_000;
/**
 * The export writes images.openfoodfacts.org, which serves a seven kilobyte
 * thumbnail in fourteen seconds. The same path on their CDN answers in a
 * sixth of a second.
 */
const SLOW_HOST = 'https://images.openfoodfacts.org/';
const FAST_HOST = 'https://static.openfoodfacts.org/';
/** Enough to fill a screen of results while the names are still being read. */
const WARM_AT_ONCE = 8;

export class CatalogImagesService {
  private readonly logger = new Logger(CatalogImagesService.name);
  private readonly pending = new Map<string, Promise<string | null>>();

  constructor(
    private readonly db: Database,
    private readonly config: ConfigService,
  ) {}

  private path(barcode: string, full: boolean): string {
    const name = full ? `${barcode}.full.jpg` : `${barcode}.jpg`;
    return resolve(this.config.get('MIOUM_CATALOG_DIR', '.catalog'), 'images', name);
  }

  /**
   * The packaging shot, kept here after the first person asks for it. Open Food
   * Facts is the only place that has it and takes a dozen seconds to hand it
   * over, which is a dozen seconds too many under a search field.
   */
  async stream(barcode: string, full = false): Promise<Readable> {
    const file = this.path(barcode, full);
    try {
      await stat(file);
      return createReadStream(file);
    } catch {
      // Not held yet: fetch it now, and let the next reader find it.
    }

    const stored = await this.fetchOnce(barcode, full);
    if (stored === null) throw new NotFoundException('image_not_found');
    return createReadStream(stored);
  }

  /** The same shot as bytes, for a meal that wants to keep it as its own. */
  async bytes(barcode: string): Promise<Buffer | null> {
    const stored = await this.fetchOnce(barcode);
    if (stored === null) return null;

    try {
      return await readFile(stored);
    } catch {
      return null;
    }
  }

  /** Pulls what a page of results will ask for, so the asking finds it there. */
  warm(barcodes: string[]): void {
    const queue = [...barcodes];
    const pull = async (): Promise<void> => {
      for (let code = queue.shift(); code !== undefined; code = queue.shift()) {
        await this.fetchOnce(code);
      }
    };
    for (let worker = 0; worker < WARM_AT_ONCE; worker += 1) {
      void pull();
    }
  }

  /** One fetch per barcode at a time, however many readers are waiting. */
  private fetchOnce(barcode: string, full = false): Promise<string | null> {
    const key = full ? `${barcode}:full` : barcode;
    const running = this.pending.get(key);
    if (running !== undefined) return running;

    const work = this.download(barcode, full).finally(() => this.pending.delete(key));
    this.pending.set(key, work);
    return work;
  }

  private async download(barcode: string, full: boolean): Promise<string | null> {
    const file = this.path(barcode, full);
    try {
      await stat(file);
      return file;
    } catch {
      // Still missing, which is why we are here.
    }

    const entry = await Effect.runPromise(
      Effect.map(
        this.db.query.catalogEntry.findFirst({ where: { barcode }, columns: { imageUrl: true } }),
        (row) => row ?? null,
      ),
    );
    const thumbnail = entry?.imageUrl ?? (await this.fromProduct(barcode));
    if (!thumbnail) return null;
    // Open Food Facts names every cut of a shot alike and ends it with its size.
    const source = full ? thumbnail.replace(/\.(100|200|400)\.jpg$/, '.full.jpg') : thumbnail;

    try {
      const response = await fetch(source.replace(SLOW_HOST, FAST_HOST), {
        headers: { 'user-agent': this.config.get('MIOUM_OFF_USER_AGENT', 'Mioum/0.1') },
        signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      });
      if (!response.ok) return null;

      const body = Buffer.from(await response.arrayBuffer());
      if (body.byteLength === 0) return null;

      await mkdir(resolve(file, '..'), { recursive: true });
      // Written aside and moved, so a reader never opens a half-written file.
      await writeFile(`${file}.part`, body);
      await rename(`${file}.part`, file);
      return file;
    } catch {
      this.logger.warn(`no image for ${barcode}`);
      return null;
    }
  }

  private async fromProduct(barcode: string): Promise<string | null> {
    const product = await Effect.runPromise(
      Effect.map(
        this.db.query.product.findFirst({ where: { barcode }, columns: { imageUrl: true } }),
        (row) => row ?? null,
      ),
    );
    return product?.imageUrl ?? null;
  }
}
