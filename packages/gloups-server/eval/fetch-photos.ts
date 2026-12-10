/**
 * Downloads the overhead photo of every dish in photo-dataset.json that is not
 * on disk yet. The photos stay out of git:
 *   bun run --filter @gloups/server eval:photos
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const OVERHEAD = 'https://storage.googleapis.com/nutrition5k_dataset/nutrition5k_dataset/imagery/realsense_overhead';

async function main(): Promise<void> {
  const { cases } = JSON.parse(readFileSync(resolve(__dirname, 'photo-dataset.json'), 'utf8')) as {
    cases: { id: string }[];
  };
  const folder = resolve(__dirname, 'photos');
  mkdirSync(folder, { recursive: true });

  for (const { id } of cases) {
    const target = resolve(folder, `${id}.png`);
    if (existsSync(target)) continue;

    const response = await fetch(`${OVERHEAD}/${id}/rgb.png`);
    if (!response.ok) throw new Error(`${id}: ${response.status}`);
    writeFileSync(target, Buffer.from(await response.arrayBuffer()));
    console.log(`${id} fetched`);
  }
}

void main();
