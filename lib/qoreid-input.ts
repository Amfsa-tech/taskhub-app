/** Optional phone data must be an international number, never a local 080… value. */
export function qoreidPhone(value?: string): string | undefined {
  const phone = value?.trim().replace(/[\s().-]/g, '') || '';
  if (/^0[789]\d{9}$/.test(phone)) return `+234${phone.slice(1)}`;
  if (/^234[789]\d{9}$/.test(phone)) return `+${phone}`;
  return /^\+[1-9]\d{7,14}$/.test(phone) ? phone : undefined;
}

export function qoreidSessionToken(session: { sdkSessionToken?: string; expiresAt?: string | null }, now = Date.now()): string {
  const token = session.sdkSessionToken?.trim();
  if (!token) throw new Error('Verification could not prepare a secure session. Please try again.');
  if (session.expiresAt && (!Number.isFinite(Date.parse(session.expiresAt)) || Date.parse(session.expiresAt) <= now)) {
    throw new Error('Your verification session expired before it could open. Please start verification again.');
  }
  return token;
}

export const QOREID_REQUEST_ERROR = 'The verification provider could not load this session. Please try again. If this continues, contact support. Your identity has not been verified.';
