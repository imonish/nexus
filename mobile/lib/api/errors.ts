/**
 * One error type for everything the API layer can throw.
 * `message` is always safe to show to the user: it comes either from the hub's
 * `{"error": {"code", "message"}}` body or from our own friendly wording.
 */
export class ApiError extends Error {
  readonly code: string;
  /** HTTP status, or null for network/timeout errors. */
  readonly status: number | null;

  constructor(code: string, message: string, status: number | null = null) {
    super(message);
    this.name = 'ApiError';
    this.code = code;
    this.status = status;
    // Keeps `instanceof ApiError` working after Babel transpiles the class.
    Object.setPrototypeOf(this, ApiError.prototype);
  }
}

export const GENERIC_ERROR_MESSAGE = 'Something went wrong. Please try again.';

/**
 * Turns any thrown value into a short sentence for the UI.
 * Unknown errors never leak their technical message or stack trace.
 */
export function toUserMessage(error: unknown): string {
  if (error instanceof ApiError && error.message.trim().length > 0) return error.message;
  return GENERIC_ERROR_MESSAGE;
}

/** True for 4xx answers: retrying the same request will not help. */
export function isClientError(error: unknown): boolean {
  return (
    error instanceof ApiError && error.status !== null && error.status >= 400 && error.status < 500
  );
}
