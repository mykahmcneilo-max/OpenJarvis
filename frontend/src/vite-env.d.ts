/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly RUDY_BUILD?: boolean;
  readonly VITE_RUDY_COMMAND?: string;
  readonly VITE_API_URL?: string;
  readonly VITE_JARVIS_API_KEY?: string;
  readonly VITE_OPENJARVIS_API_KEY?: string;
  readonly VITE_RUDY_API_ROOT?: string;
  readonly VITE_SUPABASE_URL?: string;
  readonly VITE_SUPABASE_ANON_KEY?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
