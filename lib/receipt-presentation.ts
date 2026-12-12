type Receipt = { purpose?: string; paymentPurpose?: string; provider?: string; paymentMethod?: string; taskerReceived?: number | null; amount?: number; description?: string };

/** A task receipt must select the payout ledger entry, never an arbitrary fee. */
export function taskReceiptReference(id: string, taskContext: boolean): string {
  return taskContext && /^[a-f\d]{24}$/i.test(id) ? `ESC-REL-${id}` : id;
}

export function receiptPresentation(receipt: Receipt) {
  const purpose = receipt.purpose || receipt.paymentPurpose;
  const payout = purpose === 'escrow_release';
  const channel = receipt.paymentMethod || receipt.provider;
  const internal = channel?.toLowerCase() === 'system';
  return {
    amount: payout && typeof receipt.taskerReceived === 'number' && Number.isFinite(receipt.taskerReceived) ? receipt.taskerReceived : receipt.amount,
    amountLabel: payout ? 'Tasker payout' : purpose === 'platform_fee' ? 'Platform fee' : 'Transaction amount',
    method: internal ? (purpose?.startsWith('escrow_') || purpose === 'platform_fee' ? 'Task escrow' : undefined) : channel,
  };
}
