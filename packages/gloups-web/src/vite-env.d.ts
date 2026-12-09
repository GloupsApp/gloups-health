/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_GLOUPS_API_URL?: string;
  readonly VITE_GLOUPS_SOCIAL?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
