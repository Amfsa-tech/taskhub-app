/**
 * A mistyped email domain (e.g. gmail.co) comes back as 400 EMAIL_DOMAIN_TYPO with a
 * corrected `suggestion`. Returns a friendly message with the suggestion, or undefined
 * when the error isn't an email-domain typo. Works with ApiError (which exposes `.code`
 * and `.body`) and with any plain error carrying the same shape.
 */
export function emailDomainTypoMessage(error: unknown): string | undefined {
  const err = error as {
    code?: string;
    body?: { code?: string; suggestion?: string; message?: string };
    message?: string;
  } | null | undefined;
  const code = err?.code ?? err?.body?.code;
  if (code !== 'EMAIL_DOMAIN_TYPO') return undefined;
  const suggestion = err?.body?.suggestion;
  if (suggestion) return `Did you mean ${suggestion}? Please check your email address.`;
  return err?.body?.message ?? err?.message ?? 'Please check your email address.';
}
