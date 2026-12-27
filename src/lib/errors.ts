/**
 * Structured error returned by the shared service layer, REST API, and MCP tools.
 * Every error includes a machine-readable `code`, a plain message, and `recovery`
 * guidance explaining how the user or AI client can recover safely.
 */
export class AppError extends Error {
  public readonly code: string;
  public readonly httpStatus: number;
  public readonly recovery: string;
  public readonly details?: Record<string, unknown>;

  constructor(params: {
    code: string;
    message: string;
    httpStatus?: number;
    recovery: string;
    details?: Record<string, unknown>;
  }) {
    super(params.message);
    this.name = "AppError";
    this.code = params.code;
    this.httpStatus = params.httpStatus ?? 400;
    this.recovery = params.recovery;
    this.details = params.details;
  }

  toJSON() {
    return {
      code: this.code,
      message: this.message,
      recovery: this.recovery,
      ...(this.details ? { details: this.details } : {}),
    };
  }
}

export function isAppError(err: unknown): err is AppError {
  return err instanceof AppError;
}

export function toStructuredError(err: unknown): {
  code: string;
  message: string;
  recovery: string;
  httpStatus: number;
  details?: Record<string, unknown>;
} {
  if (isAppError(err)) {
    return {
      code: err.code,
      message: err.message,
      recovery: err.recovery,
      httpStatus: err.httpStatus,
      details: err.details,
    };
  }
  const message =
    err instanceof Error ? err.message : "An unexpected error occurred.";
  return {
    code: "INTERNAL_ERROR",
    message,
    recovery: "Retry the request. If the issue persists, check server logs.",
    httpStatus: 500,
  };
}
