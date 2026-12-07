interface PgError {
  code?: string;
  constraint?: string;
  cause?: unknown;
}

/** Unwraps driver errors, which Drizzle may nest under `cause`. */
export function pgError(err: unknown): PgError | null {
  let current: unknown = err;
  for (let depth = 0; current && depth < 3; depth++) {
    const e = current as PgError;
    if (typeof e.code === 'string' && /^[0-9A-Z]{5}$/.test(e.code)) return e;
    current = e.cause;
  }
  return null;
}

export function isUniqueViolation(err: unknown, constraint?: string) {
  const e = pgError(err);
  return e?.code === '23505' && (!constraint || e.constraint === constraint);
}
