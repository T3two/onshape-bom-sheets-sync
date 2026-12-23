export type AppErrorCode =
  | "CONFIG_ERROR"
  | "ONSHAPE_AUTH_ERROR"
  | "GOOGLE_AUTH_ERROR"
  | "VALIDATION_ERROR"
  | "BOM_UNAVAILABLE"
  | "SHEETS_ERROR"
  | "EXTERNAL_API_ERROR";

/**
 * Controlled error type whose message is always safe to show in the UI.
 * Never attach raw tokens, secrets, or sensitive upstream payloads to `message`.
 */
export class AppError extends Error {
  public readonly status: number;
  public readonly code: AppErrorCode;

  constructor(message: string, status = 500, code: AppErrorCode = "EXTERNAL_API_ERROR") {
    super(message);
    this.name = "AppError";
    this.status = status;
    this.code = code;
  }
}

export function toSafeErrorPayload(err: unknown): {
  status: number;
  body: { error: string; code: AppErrorCode };
} {
  if (err instanceof AppError) {
    return {
      status: err.status,
      body: { error: err.message, code: err.code },
    };
  }
  return {
    status: 500,
    body: {
      error: "An unexpected server error occurred. Please try again.",
      code: "EXTERNAL_API_ERROR",
    },
  };
}
