import { NextResponse } from "next/server";
import { ZodError } from "zod";

export type ApiErrorCode =
  | "VALIDATION_ERROR"
  | "UNAUTHORIZED"
  | "FORBIDDEN"
  | "NOT_FOUND"
  | "CONFLICT"
  | "EXTERNAL_API_ERROR"
  | "OAUTH_REVOKED"
  | "RATE_LIMITED"
  | "NOT_IMPLEMENTED"
  | "INTERNAL_ERROR";

export interface ApiSuccessResponse<T> {
  ok: true;
  data: T;
  meta?: Record<string, unknown>;
}

export interface ApiErrorResponse {
  ok: false;
  error: {
    code: ApiErrorCode;
    message: string;
    details?: unknown;
  };
}

/**
 * Structured application error mapped cleanly to HTTP status codes by handleRouteError.
 */
export class ApiError extends Error {
  public readonly status: number;
  public readonly code: ApiErrorCode;
  public readonly details?: unknown;

  constructor(
    code: ApiErrorCode,
    message: string,
    status: number,
    details?: unknown,
  ) {
    super(message);
    this.name = "ApiError";
    this.code = code;
    this.status = status;
    this.details = details;
  }
}

/**
 * Returns a standardized success JSON response envelope.
 */
export function apiOk<T>(
  data: T,
  init?: {
    status?: number;
    meta?: Record<string, unknown>;
    headers?: HeadersInit;
  },
): NextResponse<ApiSuccessResponse<T>> {
  const body: ApiSuccessResponse<T> = {
    ok: true,
    data,
    ...(init?.meta ? { meta: init.meta } : {}),
  };

  return NextResponse.json(body, {
    status: init?.status ?? 200,
    headers: init?.headers,
  });
}

/**
 * Returns a standardized error JSON response envelope.
 */
export function apiError(
  code: ApiErrorCode,
  message: string,
  status: number,
  details?: unknown,
  headers?: HeadersInit,
): NextResponse<ApiErrorResponse> {
  const body: ApiErrorResponse = {
    ok: false,
    error: {
      code,
      message,
      ...(details !== undefined ? { details } : {}),
    },
  };

  return NextResponse.json(body, { status, headers });
}

/**
 * Maps thrown ZodError, ApiError, or unexpected errors to safe HTTP error envelopes.
 */
export function handleRouteError(error: unknown): NextResponse<ApiErrorResponse> {
  if (error instanceof ZodError) {
    return apiError(
      "VALIDATION_ERROR",
      "Request validation failed.",
      400,
      error.flatten(),
    );
  }

  if (error instanceof ApiError) {
    return apiError(error.code, error.message, error.status, error.details);
  }

  return apiError(
    "INTERNAL_ERROR",
    "An unexpected internal error occurred.",
    500,
  );
}

