/** Keep the operation ID and timestamp across retries of an unchanged form. */
export class PendingFinancialRequest {
  private pending: { signature: string; requestId: string; occurredAt: string } | null = null;

  prepare<T extends Record<string, unknown>>(scope: string, fields: T, includeTimestamp = false) {
    const signature = JSON.stringify([scope, fields]);
    if (this.pending?.signature !== signature) {
      this.pending = { signature, requestId: crypto.randomUUID(), occurredAt: new Date().toISOString() };
    }
    return { ...fields, requestId: this.pending.requestId,
      ...(includeTimestamp ? { occurredAt: this.pending.occurredAt } : {}) };
  }

  clear(): void { this.pending = null; }
}
