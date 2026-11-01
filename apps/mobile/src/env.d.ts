declare namespace NodeJS {
  interface ProcessEnv {
    readonly EXPO_PUBLIC_API_URL?: string;
    readonly EXPO_PUBLIC_RELEASE?: string;
    readonly EXPO_PUBLIC_TELEMETRY_ENABLED?: string;
    readonly EXPO_PUBLIC_CRASH_DSN?: string;
  }
}
