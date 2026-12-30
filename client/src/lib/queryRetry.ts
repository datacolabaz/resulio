import { TRPCClientError } from "@trpc/client";

/**
 * A 4xx answer (missing, forbidden, malformed, signed out) will not change on a second try, so the
 * page can say so at once. Rate limits and timeouts are worth another go, as are network failures.
 */
export function shouldRetryQuery(failureCount: number, error: unknown) {
  const status = error instanceof TRPCClientError ? (error.data as { httpStatus?: number } | null | undefined)?.httpStatus : undefined;
  if (status && status >= 400 && status < 500 && status !== 408 && status !== 429) return false;
  return failureCount < 3;
}

export const isMissingError = (error: unknown) => {
  const code = error instanceof TRPCClientError ? (error.data as { code?: string } | null | undefined)?.code : error instanceof Error ? error.message : null;
  return code === "NOT_FOUND" || code === "FORBIDDEN" || code === "BAD_REQUEST";
};
