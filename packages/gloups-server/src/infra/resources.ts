import * as Axiom from '@alchemy.run/axiom';
import * as Cloudflare from '@alchemy.run/cloudflare';
import * as Neon from '@alchemy.run/neon';
import * as Alchemy from 'alchemy';
import { adopt } from 'alchemy/AdoptPolicy';
import * as Output from 'alchemy/Output';
import * as RemovalPolicy from 'alchemy/RemovalPolicy';
import { Config, Context, Effect, Layer, Path, pipe, String as Str } from 'effect';

/** Resolved when the module loads, as before any runtime exists, with Effect's POSIX path. */
const migrationsDir = Layer.build(Path.layer).pipe(
  Effect.map((context) => Context.get(context, Path.Path).resolve(import.meta.dirname, '../../drizzle')),
  Effect.scoped,
  Effect.runSync,
);

/** Targeted EU placement co-locating Workers in Frankfurt alongside Neon and EU R2. */
export const EU_PLACEMENT = {
  mode: 'targeted',
  region: 'aws:eu-central-1',
} as const;

function stageSlug(stage: string) {
  return pipe(stage, Str.replaceAll(/[^a-zA-Z0-9-]/g, '-'), Str.toLowerCase);
}

/**
 * Neon PostgreSQL in Frankfurt (EU). Every stage provisions an isolated project
 * and applies the committed Drizzle SQL migrations on deploy; production is
 * retained on removal while PR previews destroy cleanly on close.
 */
export const NeonDb = Effect.gen(function* () {
  const { stage } = yield* Alchemy.Stack;
  const prod = stage === 'prod';
  const orgId = yield* Config.String('NEON_ORG_ID').pipe(Config.withDefault(''));

  const project = yield* Neon.Project('GloupsDb', {
    region: 'aws-eu-central-1',
    pgVersion: 18,
    migrations: migrationsDir,
    ...(orgId === '' ? {} : { orgId }),
  }).pipe(adopt(true), RemovalPolicy.retain(prod));

  return {
    origin: project.origin,
    pooledOrigin: project.pooledOrigin,
  };
});

/**
 * Edge connection pooler in front of Neon Postgres. Caching stays disabled so
 * Better Auth sessions, OAuth grants, and health logs are never stale.
 * Production retains it on removal: the retained API Worker reads through it.
 */
export const Hyperdrive = Effect.gen(function* () {
  const { stage } = yield* Alchemy.Stack;
  const db = yield* NeonDb;
  return yield* Cloudflare.Hyperdrive.Connection('GloupsHyperdrive', {
    origin: db.origin,
    dev: db.pooledOrigin,
    caching: { disabled: true },
  }).pipe(RemovalPolicy.retain(stage === 'prod'));
});

/** EU-resident R2 bucket for user meal photos and resized thumbnails. */
export const PhotosBucket = Cloudflare.R2.Bucket(
  'GloupsPhotos',
  Alchemy.Stack.useSync(({ stage }) => ({
    jurisdiction: 'eu' as const,
    locationHint: 'weur' as const,
    forceDestroy: stage !== 'prod',
  })),
);

/** EU-resident R2 bucket for cached Open Food Facts images and offline SQLite catalogues. */
export const CatalogBucket = Cloudflare.R2.Bucket(
  'GloupsCatalog',
  Alchemy.Stack.useSync(({ stage }) => ({
    jurisdiction: 'eu' as const,
    locationHint: 'weur' as const,
    forceDestroy: stage !== 'prod',
  })),
);

/** Write-only Analytics Engine dataset for anonymous mobile operation and screen events. */
export const MobileEvents = Cloudflare.AnalyticsEngine.Dataset('GloupsMobileEvents', {
  dataset: 'gloups_mobile_events',
});

/** Axiom dataset for Gloups API OpenTelemetry traces (7-day retention). */
export const AxiomTraces = Axiom.Dataset(
  'GloupsTraces',
  Alchemy.Stack.useSync(({ stage }) => ({
    name: `gloups-${stageSlug(stage)}-traces`,
    kind: 'otel:traces:v1' as const,
    description: 'Gloups API OpenTelemetry traces',
    retentionDays: 7,
    useRetentionPeriod: true,
  })),
).pipe(adopt(true));

/** Axiom dataset for Gloups API operational logs (7-day retention). */
export const AxiomLogs = Axiom.Dataset(
  'GloupsLogs',
  Alchemy.Stack.useSync(({ stage }) => ({
    name: `gloups-${stageSlug(stage)}-logs`,
    kind: 'otel:logs:v1' as const,
    description: 'Gloups API operational logs',
    retentionDays: 7,
    useRetentionPeriod: true,
  })),
).pipe(adopt(true));

/** Axiom dataset for Gloups API metrics (7-day retention). */
export const AxiomMetrics = Axiom.Dataset(
  'GloupsMetrics',
  Alchemy.Stack.useSync(({ stage }) => ({
    name: `gloups-${stageSlug(stage)}-metrics`,
    kind: 'otel:metrics:v1' as const,
    description: 'Gloups API metrics',
    retentionDays: 7,
    useRetentionPeriod: true,
  })),
).pipe(adopt(true));

/** Least-privilege Axiom ingest token scoped solely to this stage's three OTel datasets. */
export const AxiomIngest = Effect.gen(function* () {
  const { stage } = yield* Alchemy.Stack;
  const traces = yield* AxiomTraces;
  const logs = yield* AxiomLogs;
  const metrics = yield* AxiomMetrics;
  const slug = stageSlug(stage);

  return yield* Axiom.ApiToken('GloupsAxiomIngest', {
    name: `gloups-${slug}-ingest`,
    description: 'Worker OTLP ingest token for Gloups API',
    datasetCapabilities: Output.all(traces.name, logs.name, metrics.name).pipe(
      Output.map(([tracesName, logsName, metricsName]) => ({
        [tracesName]: { ingest: ['create'] },
        [logsName]: { ingest: ['create'] },
        [metricsName]: { ingest: ['create'] },
      })),
    ),
  });
});
