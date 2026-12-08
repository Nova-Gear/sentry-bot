/** Platform yang didukung. */
export type Platform = 'darwin' | 'win32';

/** Arsitektur CPU yang didukung. */
export type Arch = 'arm64' | 'x64';

export interface AppInfo {
  readonly name: 'Sentry Bot';
  readonly slug: 'sentry-bot';
  readonly version: string;
  readonly platform: Platform;
  readonly arch: Arch;
}

/** Konfigurasi model/provider yang aktif. */
export interface ModelConfig {
  readonly model: string;
  readonly provider: string;
  readonly baseUrl: string;
  /** True bila API key sudah tersimpan. Nilai key-nya sendiri tidak pernah dikirim ke UI. */
  readonly apiKeySet: boolean;
  /** Dari mana kunci berasal; null bila tidak ada. */
  readonly apiKeySource?: 'keychain' | 'env' | 'dotenv' | null;
  readonly maxTokens: number;
  /** Batas konteks model aktif (token), bila provider menyediakannya. */
  readonly contextWindow?: number;
}

/** Level reasoning yang bisa dipilih user (cocok dengan hermes). */
export type ThinkingLevel = 'none' | 'minimal' | 'low' | 'medium' | 'high' | 'xhigh';

/**
 * Perilaku agent satu sesi.
 *  - `build`: boleh mengubah file & menjalankan perintah.
 *  - `plan` : hanya membaca/analisis; dilarang menulis file atau menjalankan
 *             perintah yang mengubah keadaan.
 */
export type AgentMode = 'build' | 'plan';

/**
 * Kapan agent meminta izin sebelum menjalankan tool.
 *  - `manual`: setiap tool berisiko meminta persetujuan (paling aman).
 *  - `smart` : hanya tool yang dinilai berisiko oleh agent.
 *  - `yolo`  : tanpa persetujuan (hanya untuk pengguna mahir).
 */
export type ApprovalMode = 'manual' | 'smart' | 'yolo';

/** Konfigurasi endpoint kustom (provider OpenAI-compatible di luar preset). */
export interface CustomEndpoint {
  readonly baseUrl: string;
  readonly model: string;
  readonly apiKeySet: boolean;
}

/** Status mesin hermes di mesin user. */
export type EngineStatus = 'checking' | 'installed' | 'missing' | 'installing' | 'error';

export interface EngineState {
  readonly status: EngineStatus;
  readonly version: string | null;
  readonly binaryPath: string | null;
  readonly message: string | null;
}

/** Status koneksi gateway hermes. */
export type GatewayStatus = 'stopped' | 'starting' | 'ready' | 'error';

export interface AppConfig {
  readonly app: AppInfo;
  readonly model: ModelConfig;
  readonly thinking: ThinkingLevel;
  readonly workdir: string;
  readonly engine: EngineState;
  readonly gateway: GatewayStatus;
  /** Endpoint kustom bila provider = 'custom'. */
  readonly customEndpoint?: CustomEndpoint;
  /** Perilaku agent (build/plan). */
  readonly agentMode: AgentMode;
  /** Batas langkah per turn. */
  readonly maxTurns: number;
  /** Kebijakan persetujuan tool. */
  readonly approvalMode: ApprovalMode;
  /** Persona yang otomatis dipakai chat baru. */
  readonly defaultPersonaId: string | null;
}

/** Model yang tersedia untuk dipilih. */
export interface ModelPresetInfo {
  readonly provider: string;
  readonly model: string;
  readonly label: string;
  readonly baseUrl: string;
  readonly isActive: boolean;
  /** Batas konteks model (token), dari provider. */
  readonly contextWindow?: number;
  /** Batas token keluaran model, dari provider. */
  readonly maxOutputTokens?: number;
}

/** Daftar model + model yang sedang aktif. */
export interface ModelInfo {
  readonly active: {
    readonly provider: string;
    readonly model: string;
    readonly baseUrl: string;
  };
  readonly presets: readonly ModelPresetInfo[];
}
