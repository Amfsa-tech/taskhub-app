export const CANCELLATION_REASONS = [
  { value: 'changed_mind', label: 'Changed my mind' },
  { value: 'found_someone_else', label: 'Found someone else' },
  { value: 'not_needed', label: 'Task no longer needed' },
  { value: 'budget_issues', label: 'Budget issues' },
  { value: 'tasker_unresponsive', label: 'Tasker was unresponsive' },
  { value: 'other', label: 'Others' },
] as const;
export function canCancelTask(status?: string | null): boolean {
  return ['open', 'assigned', 'in-progress'].includes(status || '');
}
export function canDeleteTask(status?: string | null): boolean {
  return !!status && !['in-progress', 'awaiting-confirmation', 'completed'].includes(status);
}
/** Reject missing reasons before a cancellation can reach the server. */
export function requireCancellationReason(reason?: string | null): string {
  const text = reason?.trim() || '';
  if (!text) throw new Error('Please choose a reason for cancelling this task.');
  if (text.length > 500) throw new Error('Your cancellation reason must be 500 characters or fewer.');
  return text;
}
export function cancellationReasonValue(selection: string, custom: string): string {
  if (!CANCELLATION_REASONS.some(option => option.value === selection)) throw new Error('Please choose a reason for cancelling this task.');
  if (selection === 'other') {
    const text = custom.trim();
    if (!text) throw new Error('Please enter your cancellation reason.');
    if (text.length > 500) throw new Error('Your cancellation reason must be 500 characters or fewer.');
    return text;
  }
  return selection;
}
export function cancellationReasonLabel(reason?: string | null): string | null {
  const text = reason?.trim();
  return text ? CANCELLATION_REASONS.find(option => option.value === text)?.label || text : null;
}
export function cancellationMessage(refundedAmount?: number): string {
  return typeof refundedAmount === 'number' && Number.isFinite(refundedAmount) && refundedAmount > 0
    ? `Your task has been cancelled. ₦${refundedAmount.toLocaleString('en-NG', { maximumFractionDigits: 2 })} has been returned to your wallet.`
    : 'Your task has been cancelled.';
}
