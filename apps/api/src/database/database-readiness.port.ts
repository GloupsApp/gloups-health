export const DATABASE_READY = Symbol("DATABASE_READY");

export interface DatabasePoolStats {
  total: number;
  idle: number;
  waiting: number;
  maximum: number;
}

export const DATABASE_POOL_STATS = Symbol("DATABASE_POOL_STATS");
