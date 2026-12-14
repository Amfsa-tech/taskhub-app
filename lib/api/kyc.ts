import { isNameMismatch, isDuplicateIdentity, type VerificationDecision } from '@/lib/verification-status';
// Native capture uses short-lived backend sessions; the backend alone decides approval.

import { api } from './client';
import { parseKycProviders } from '@/lib/kyc-providers';

export async function getKycProviders(signal?: AbortSignal) {
  return parseKycProviders(await api.get<unknown>('/api/v1/kyc/providers', { auth: false, signal, timeoutMs: 12000, cache: 'no-store' }));
}

/** Credentials for the QoreID frontend SDK. Useless without that SDK. */
export interface NinKycSession {
  sdkSessionToken: string;
  preparationTimeoutMs?: number;
  /** Correlates this attempt; echo it back on failure via `reportKycFailure`. */
  clientReference: string;
  providerSessionId?: string;
  expiresAt?: string;
  /** Server-resolved names to send to the QoreID SDK exactly (first word only first name, split middle/last). */
  applicant?: { firstname?: string; middlename?: string; lastname?: string };
}

export interface NinKycSessionResponse {
  status: string;
  message: string;
  data: NinKycSession;
}

/**
 * Open a QoreID verification session.
 *
 * Side effect: upserts a `pending` KYC record server-side. Only call this when
 * the QoreID SDK is present and will immediately continue the flow, otherwise
 * it leaves an orphaned pending record for admins to chase.
 *
 * Also reachable as `POST /api/nin/submit-nin` — the two routes share one
 * controller. This binding uses the `/api/v1/nin` pair so it sits alongside
 * `reportKycFailure`.
 */
export function initiateNinKyc() {
  return api.post<NinKycSessionResponse>('/api/v1/nin/verify-nin');
}

/** Mark a started QoreID attempt as failed (SDK crash, user abandoned). */
export function reportKycFailure(clientReference: string, errorReason?: string, errorCode?: string) {
  return api.post<{ message: string }>('/api/v1/nin/kyc-failure', {
    clientReference,
    errorReason,
    errorCode,
  });
}

/** Hand the backend a Didit session id so its webhook can resolve the user. */
export function registerDiditSession(sessionId: string) {
  return api.post<{ success: boolean; message: string }>('/api/v1/kyc/register-session', {
    sessionId,
  });
}

/**
 * Create a Didit verification session (tasker-only). The backend calls Didit
 * with its server-side API key and registers the session → user mapping, so
 * the mobile SDK uses the token from its documented hosted-session URL.
 * 503 means Didit isn't configured on the server; 409 means already verified.
 */
export function createDiditKycSession() {
  return api.post<{ success: boolean; data: { sessionId?: string; sessionToken?: string; session_token?: string; url?: string; status?: string; resumed?: boolean } }>(
    '/api/v1/kyc/create-session',
  );
}

export type KycRecordStatus = 'not_started' | 'in_progress' | 'pending' | 'under_review' | 'approved' | 'rejected';

/**
 * Latest KYC decision across verification providers. Keep duplicate/fraud flags
 * and the backend retry policy alongside capture-session and rejection details.
 */
export interface KycStatusResponse {
  success: boolean;
  data: {
    status: KycRecordStatus;
    isVerified: boolean;
    sessionUrl?: string | null;
    sessionId?: string | null;
    maskedNin?: string;
    verifiedAt?: string;
    rejectionReasons?: string[];
    updatedAt?: string;
    /** Whether the NIN names can still be edited before verification starts. */
    namesEditable?: boolean;
  } & VerificationDecision;
}

/**
 * Update the NIN names the backend sends to QoreID. Call before verify-nin when names are
 * editable. 400 → { field, message } for a field error; 409 KYC_IN_PROGRESS /
 * identity_fields_locked → names are locked.
 */
export function updateNinNames(payload: { firstName: string; middleName?: string; lastName: string }) {
  return api.put<{ status?: string; message?: string }>('/api/v1/nin/names', payload);
}

export async function getKycStatus(signal?: AbortSignal) {
  const response = await api.get<KycStatusResponse>('/api/v1/kyc/verification-status', { signal, timeoutMs: 12000 });
  const data = response.data;
  if (!data || !['not_started', 'pending', 'in_progress', 'under_review', 'approved', 'rejected'].includes(data.status)) {
    throw new Error('Identity verification status is unavailable');
  }
  return { ...response, data: { ...data, isVerified: data.status === 'approved' && data.isVerified === true && !isNameMismatch(data) && !isDuplicateIdentity(data) && !data.isFraudFlagged } };
}
