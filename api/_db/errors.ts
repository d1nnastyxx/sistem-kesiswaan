export class DatabaseError extends Error {
  public readonly code: string;
  public readonly provider?: string;

  constructor(code: string, message: string, provider?: string, options?: ErrorOptions) {
    super(message, options);
    this.name = 'DatabaseError';
    this.code = code;
    this.provider = provider;
  }
}

export class DatabaseConfigError extends DatabaseError {
  constructor(message: string, provider?: string) {
    super('DB_CONFIG_ERROR', message, provider);
    this.name = 'DatabaseConfigError';
  }
}

export class UnsupportedProviderError extends DatabaseError {
  public readonly planned: boolean;

  constructor(provider: string, planned = false) {
    const msg = planned
      ? `Database provider "${provider}" telah dipersiapkan secara arsitektural namun adapternya belum diimplementasikan. Gunakan DB_PROVIDER=redis untuk produksi atau DB_PROVIDER=memory untuk pengujian.`
      : `Database provider "${provider}" tidak dikenali. Provider yang valid: redis, memory (planned: mysql, postgres, mongodb, sqlite).`;
    super('DB_UNSUPPORTED_PROVIDER', msg, provider);
    this.name = 'UnsupportedProviderError';
    this.planned = planned;
  }
}

export class UnsupportedOperationError extends DatabaseError {
  public readonly operation: string;

  constructor(provider: string, operation: string) {
    super(
      'DB_UNSUPPORTED_OPERATION',
      `Operasi "${operation}" tidak didukung oleh database provider "${provider}".`,
      provider
    );
    this.name = 'UnsupportedOperationError';
    this.operation = operation;
  }
}
