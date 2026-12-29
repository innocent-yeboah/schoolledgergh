import * as Sentry from "@sentry/nextjs";

export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    await import("./sentry.server.config");
  }
  if (process.env.NEXT_RUNTIME === "edge") {
    await import("./sentry.edge.config");
  }
}

export const onRequestError: typeof Sentry.captureRequestError = async (...args) => {
  Sentry.captureRequestError(...args);
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  try {
    const { recordAppError } = await import("@/lib/events/errors");
    const error = args[0];
    const request = args[1] as { path?: string } | undefined;
    await recordAppError({
      source: "request",
      path: request?.path ?? "",
      message: error,
      digest: typeof error === "object" && error && "digest" in error ? String((error as { digest?: string }).digest ?? "") : "",
    });
  } catch {
    // Keep the original Sentry report even if the local error table is unavailable.
  }
};
