export interface VerificationDecision {
  decisionCode?: string;
  message?: string;
  isDuplicate?: boolean;
  isNameMismatch?: boolean;
  isFraudFlagged?: boolean;
  resubmissionAllowed?: boolean;
}

export const DUPLICATE_IDENTITY_MESSAGE = 'This identity appears to already be linked to another Tasker account. If you believe this is a mistake, contact support.';

export function isDuplicateIdentity(status?: VerificationDecision | null) {
  return status?.decisionCode === 'duplicate_identity' || status?.isDuplicate === true;
}

export function isNameMismatch(status?: VerificationDecision | null) {
  return status?.decisionCode === 'name_mismatch' || status?.isNameMismatch === true;
}

export function verificationRetryBlocked(status?: (VerificationDecision & { status?: string }) | null) {
  if (isDuplicateIdentity(status)) return true;
  if (isNameMismatch(status)) return status?.resubmissionAllowed !== true;
  // Unfinished QoreID sessions can be resumed; only submitted/final decisions block a launch.
  if (['approved', 'under_review'].includes(status?.status || '')) return true;
  return (status?.status === 'rejected' || status?.isFraudFlagged === true) && status?.resubmissionAllowed !== true;
}

export function verificationMessage(status?: VerificationDecision | null) {
  return status?.message || (isNameMismatch(status) ? 'The name on your government ID does not match the name on your TaskHub account. Our support team will contact you. Contact support for help.' : isDuplicateIdentity(status) ? DUPLICATE_IDENTITY_MESSAGE : 'Your verification was not approved. Contact support for help.');
}

export function verificationPollInterval(status?: VerificationDecision & { status?: string }) {
  if (isDuplicateIdentity(status) || isNameMismatch(status) || status?.isFraudFlagged) return false;
  return status?.status === 'pending' || status?.status === 'in_progress' ? 4000 : false;
}
