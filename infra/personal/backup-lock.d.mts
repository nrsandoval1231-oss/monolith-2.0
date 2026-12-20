export function acquireBackupLock(connectionString: string): Promise<{
  signal: AbortSignal;
  release(): Promise<void>;
} | null>;
