export class ConfigService {
  constructor(private readonly env: Readonly<NodeJS.ProcessEnv> = process.env) {}

  get(key: string): string | undefined;
  get(key: string, fallback: string): string;
  get(key: string, fallback?: string): string | undefined {
    return this.env[key] ?? fallback;
  }

  getOrThrow(key: string): string {
    const value = this.get(key);
    if (value === undefined) throw new Error(`Missing configuration: ${key}`);
    return value;
  }
}
