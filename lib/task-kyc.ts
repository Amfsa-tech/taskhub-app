/** The backend decides KYC eligibility for each task category. */
export function isIdentityRequiredError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const value = error as { status?: number; code?: string; message?: string; body?: { code?: string; message?: string }; data?: { code?: string; message?: string } };
  const detail = value.body ?? value.data;
  if ((value.code ?? detail?.code) === 'KYC_REQUIRED_FOR_CATEGORY') return true;
  return value.status === 403 && /identity verification required|verify your identity|complete (?:your )?(?:identity verification|kyc)/i.test(detail?.message ?? value.message ?? '');
}
