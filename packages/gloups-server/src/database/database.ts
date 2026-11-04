import { drizzle } from "drizzle-orm/node-postgres";

export const IDENTITY_DATABASE = "iam";

export const createDatabase = (url: string) => {
  const db = drizzle({
    connection: {
      connectionString: url,
      connectionTimeoutMillis: 5000,
      max: 10,
    },
  });

  return {
    close: () => db.$client.end(),
    db,
  };
};

export type Database = ReturnType<typeof createDatabase>["db"];

export type DatabaseTransaction = Parameters<
  Parameters<Database["transaction"]>[0]
>[0];
