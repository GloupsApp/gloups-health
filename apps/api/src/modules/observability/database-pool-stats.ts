import { DATABASE_POOL_STATS } from "@database/database-readiness.port";
import type { DatabasePoolStats } from "@database/database-readiness.port";
import { Inject, Injectable } from "@nestjs/common";

@Injectable()
export class DatabasePoolStatsReader {
  private readonly readStats: () => DatabasePoolStats;

  constructor(@Inject(DATABASE_POOL_STATS) readStats: () => DatabasePoolStats) {
    this.readStats = readStats;
  }

  read() {
    return this.readStats();
  }
}
