/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_API_BASE_URL?: string;
  readonly VITE_SUPABASE_URL?: string;
  readonly VITE_ALLOWED_EVIDENCE_HOSTS?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
