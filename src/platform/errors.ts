export class AppError extends Error {
  constructor(public status: number, public code: string, message: string) { super(message); }
}

export function errorCode(error: unknown) {
  return error && typeof error === 'object' && 'code' in error ? String(error.code) : 'UNKNOWN';
}

// Retry only transactions which the database definitively aborted, never an
// arbitrary write with an ambiguous commit or an external side effect.
export async function retryTransaction<T>(run: () => Promise<T>, attempts = 3): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try { return await run(); }
    catch (error) {
      if (errorCode(error) !== 'P2034' || attempt >= attempts - 1) throw error;
      await new Promise(resolve => setTimeout(resolve, 15 * 2 ** attempt + Math.floor(Math.random() * 20)));
    }
  }
}
