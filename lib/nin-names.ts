import { ApiError } from '@/lib/api/client';

export interface NinNamesError {
  field?: 'firstName' | 'middleName' | 'lastName';
  message: string;
}

/**
 * Parses an error from PUT /api/v1/nin/names. A 400 returns the offending `field` (when a name
 * field) and its message; a 409 KYC_IN_PROGRESS / identity_fields_locked returns the locked
 * message. Returns null for any other error so the caller falls back to generic handling.
 */
export function ninNamesError(error: unknown): NinNamesError | null {
  if (!(error instanceof ApiError)) return null;
  const data = error.body && typeof error.body === 'object' ? (error.body as Record<string, unknown>) : undefined;
  if (error.status === 400) {
    const field = typeof data?.field === 'string' ? data.field : undefined;
    const norm = field === 'firstName' || field === 'middleName' || field === 'lastName' ? field : undefined;
    return { field: norm, message: typeof data?.message === 'string' && data.message ? data.message : 'Please check the highlighted name.' };
  }
  if (error.status === 409 && (data?.code === 'KYC_IN_PROGRESS' || data?.code === 'identity_fields_locked')) {
    return { message: typeof data?.message === 'string' && data.message ? data.message : "Your name can't be changed right now." };
  }
  return null;
}
