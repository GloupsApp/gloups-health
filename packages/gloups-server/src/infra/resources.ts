import path from 'node:path';
import * as Axiom from '@alchemy.run/axiom';
import * as Cloudflare from '@alchemy.run/cloudflare';
import * as Neon from '@alchemy.run/neon';
import * as Alchemy from 'alchemy';
import * as RemovalPolicy from 'alchemy/RemovalPolicy';
import { Effect } from 'effect';

const migrationsDir = path.resolve(import.meta.dirname, '../../drizzle');

function stageSlug(stage: string) {
  return stage.replaceAll(/[^a-zA-Z0-9-]/g, '-').toLowerCase();
}

/**
 * Neon PostgreSQL in Frankfurt (EU). Production and staging own their project
 * and apply the committed Drizzle SQL migrations on deploy; PR previews fork a
 * copy-on-write branch from staging so every pull request gets an isolated
 * database without provisioning a cluster.
 */
export const NeonDb = Effect.gen(function* () {
  const { stage } = yield* Alchemy.Stack;
  const prod = stage === 'prod';

  if (stage.startsWith('pr-')) {
    const project = yield* Neon.Project.ref('GloupsDb', { stage: 'staging' });
    const branch = yield* Neon.Branch('GloupsBranch', {
      project,
      migrations: migrationsDir,
    });
    return {
      origin: branch.origin,
      pooledOrigin: branch.pooledOrigin,
    };
  }

  const project = yield* Neon.Project('GloupsDb', {
    region: 'aws-eu-central-1',
    pgVersion: 18,
    migrations: migrationsDir,
  }).pipe(RemovalPolicy.retain(prod));

  return {
    origin: project.origin,
    pooledOrigin: project.pooledOrigin,
  };
});

/**
 * Edge connection pooler in front of Neon Postgres. Caching stays disabled so
 * Better Auth sessions, OAuth grants, and health logs are never stale.
 */
export const Hyperdrive = Effect.gen(function* () {
  const db = yield* NeonDb;
  return yield* Cloudflare.Hyperdrive.Connection('GloupsHyperdrive', {
    origin: db.origin,
    dev: db.pooledOrigin,
    caching: { disabled: true },
  });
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
);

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
);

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
);

/** Least-privilege Axiom ingest token scoped solely to this stage's three OTel datasets. */
export const AxiomIngest = Axiom.ApiToken(
  'GloupsAxiomIngest',
  Alchemy.Stack.useSync(({ stage }) => {
    const slug = stageSlug(stage);
    return {
      name: `gloups-${slug}-ingest`,
      description: 'Worker OTLP ingest token for Gloups API',
      datasetCapabilities: {
        [`gloups-${slug}-traces`]: { ingest: ['create'] },
        [`gloups-${slug}-logs`]: { ingest: ['create'] },
        [`gloups-${slug}-metrics`]: { ingest: ['create'] },
      },
    };
  }),
);
