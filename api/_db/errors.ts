export class DatabaseError extends Error {
  public readonly code: string;
  public readonly driver?: string;

  constructor(code: string, message: string, driver?: string, options?: ErrorOptions) {
    super(message, options);
    this.name = 'DatabaseError';
    this.code = code;
    this.driver = driver;
  }
}

export class DatabaseConfigError extends DatabaseError {
  constructor(message: string, driver?: string) {
    super('DB_CONFIG_ERROR', message, driver);
    this.name = 'DatabaseConfigError';
  }
}

export class UnsupportedDriverError extends DatabaseError {
  constructor(driver: string) {
    super(
      'DB_UNSUPPORTED_DRIVER',
      `Database driver "${driver}" tidak didukung. Driver SQL yang valid: postgres, sqlite.`,
      driver
    );
    this.name = 'UnsupportedDriverError';
  }
}

export class UniqueConstraintError extends DatabaseError {
  constructor(message: string, driver?: string, options?: ErrorOptions) {
    super('DB_UNIQUE_VIOLATION', message, driver, options);
    this.name = 'UniqueConstraintError';
  }
}

export function isUniqueViolationError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const rec = err as { code?: unknown; errcode?: unknown; message?: unknown; cause?: unknown };
  const code = String(rec.code ?? '');
  const msg = String(rec.message ?? '');
  if (
    code === '23505' ||
    code === 'SQLITE_CONSTRAINT_UNIQUE' ||
    code === 'SQLITE_CONSTRAINT_PRIMARYKEY' ||
    /UNIQUE constraint failed|duplicate key value violates unique constraint/i.test(msg)
  ) {
    return true;
  }
  if (rec.cause && rec.cause !== err) {
    return isUniqueViolationError(rec.cause);
  }
  return false;
}
