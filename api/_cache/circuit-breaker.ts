import type { CircuitBreakerOptions, CircuitState } from './contracts.js';

export class CacheTimeoutError extends Error {
  constructor(timeoutMs: number) {
    super(`Redis cache operation timed out after ${timeoutMs}ms`);
    this.name = 'CacheTimeoutError';
  }
}

/**
 * Fail-open Circuit Breaker (CLOSED -> OPEN -> HALF_OPEN) dengan timeout guard
 * dan single-probe concurrency protection agar kegagalan Redis tidak menyebabkan
 * badai reconnect atau HTTP 500 pada endpoint SQL.
 */
export class CacheCircuitBreaker {
  private state: CircuitState = 'CLOSED';
  private consecutiveFailures = 0;
  private openedAt = 0;
  private halfOpenProbeInFlight = false;

  private readonly timeoutMs: number;
  private readonly cooldownMs: number;
  private readonly failureThreshold: number;
  private readonly now: () => number;
  private readonly onStateChange?: (state: CircuitState, reason?: string) => void;

  constructor(options: CircuitBreakerOptions = {}) {
    this.timeoutMs = Math.max(50, Math.trunc(options.timeoutMs ?? 1500));
    this.cooldownMs = Math.max(100, Math.trunc(options.cooldownMs ?? 30_000));
    this.failureThreshold = Math.max(1, Math.trunc(options.failureThreshold ?? 1));
    this.now = options.now ?? (() => Date.now());
    this.onStateChange = options.onStateChange;
  }

  public getState(): CircuitState {
    if (this.state === 'OPEN' && this.now() - this.openedAt >= this.cooldownMs) {
      return 'HALF_OPEN';
    }
    return this.state;
  }

  public reset(): void {
    this.transition('CLOSED', 'manual reset');
    this.consecutiveFailures = 0;
    this.openedAt = 0;
    this.halfOpenProbeInFlight = false;
  }

  private transition(next: CircuitState, reason?: string): void {
    if (this.state === next) return;
    this.state = next;
    this.onStateChange?.(next, reason);
  }

  private canAttempt(): { allowed: boolean; isProbe: boolean } {
    if (this.state === 'CLOSED') {
      return { allowed: true, isProbe: false };
    }
    if (this.state === 'OPEN') {
      if (this.now() - this.openedAt < this.cooldownMs) {
        return { allowed: false, isProbe: false };
      }
      this.transition('HALF_OPEN', 'cooldown elapsed');
    }
    if (this.halfOpenProbeInFlight) {
      return { allowed: false, isProbe: false };
    }
    this.halfOpenProbeInFlight = true;
    return { allowed: true, isProbe: true };
  }

  private recordSuccess(isProbe: boolean): void {
    this.consecutiveFailures = 0;
    if (isProbe) {
      this.halfOpenProbeInFlight = false;
    }
    this.transition('CLOSED', 'operation succeeded');
  }

  private recordFailure(err: unknown, isProbe: boolean): void {
    if (isProbe) {
      this.halfOpenProbeInFlight = false;
    }
    this.consecutiveFailures++;
    if (isProbe || this.consecutiveFailures >= this.failureThreshold) {
      this.openedAt = this.now();
      const msg = err instanceof Error ? err.message : String(err);
      this.transition('OPEN', msg);
    }
  }

  private runWithTimeout<T>(op: () => Promise<T>): Promise<T> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeoutPromise = new Promise<never>((_resolve, reject) => {
      timer = setTimeout(() => {
        reject(new CacheTimeoutError(this.timeoutMs));
      }, this.timeoutMs);
      if (typeof timer.unref === 'function') timer.unref();
    });

    return Promise.race([op(), timeoutPromise]).finally(() => {
      if (timer !== undefined) clearTimeout(timer);
    });
  }

  /**
   * Menjalankan operasi cache secara fail-open:
   * - Jika breaker OPEN atau operasi timeout/error -> kembalikan `fallback` tanpa throw.
   */
  public async execute<T>(op: () => Promise<T>, fallback: T): Promise<T> {
    const gate = this.canAttempt();
    if (!gate.allowed) return fallback;

    try {
      const result = await this.runWithTimeout(op);
      this.recordSuccess(gate.isProbe);
      return result;
    } catch (err) {
      this.recordFailure(err, gate.isProbe);
      console.warn('[REDIS CACHE FAIL-OPEN]', err instanceof Error ? err.message : err);
      return fallback;
    }
  }
}
