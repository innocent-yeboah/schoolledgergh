export const INVALID_PORTAL_LINK = "This link is not valid.";
export const PORTAL_TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;

export function isPortalToken(value: string): boolean {
  return PORTAL_TOKEN_PATTERN.test(value);
}

export function portalPath(token: string): string {
  return `/p/${token}`;
}

export function portalReceiptPath(token: string, paymentId: string): string {
  return `/p/${token}/receipt/${encodeURIComponent(paymentId)}`;
}

export function receiptNumber(paymentId: string): string {
  return `SLR-${paymentId}`;
}
