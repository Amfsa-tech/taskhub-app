import { ApiError } from '@/lib/api/client';

/**
 * Posting a task is free. The poster funds the task only when they start engaging a tasker
 * (opening a chat, replying, inviting, or sending a hire offer). When the task isn't funded,
 * those endpoints answer 402 with code TASK_FUNDING_REQUIRED and the details below. The money
 * is held in escrow and only paid when the work is done.
 *
 * Feature-detected: it only triggers when the backend actually returns the 402, so it is safe
 * against a backend still using the old paid-posting flow.
 */
export interface TaskFundingDetails {
  amount: number;
  walletBalance: number;
  shortfall: number;
  fundEndpoint?: string;
  taskId?: string;
}

const toNumber = (value: unknown): number => {
  const n = typeof value === 'string' ? Number(value) : typeof value === 'number' ? value : NaN;
  return Number.isFinite(n) ? n : 0;
};

const taskIdFromEndpoint = (endpoint?: string): string | undefined => {
  const match = typeof endpoint === 'string' ? endpoint.match(/\/tasks\/([^/]+)\/fund/) : null;
  return match?.[1];
};

const bodyOf = (error: unknown): Record<string, unknown> | undefined => {
  if (!(error instanceof ApiError)) return undefined;
  const body = error.body;
  return body && typeof body === 'object' ? (body as Record<string, unknown>) : undefined;
};

/** Returns funding details when the error is a 402 TASK_FUNDING_REQUIRED, otherwise null. */
export function taskFundingRequired(error: unknown): TaskFundingDetails | null {
  if (!(error instanceof ApiError) || error.status !== 402) return null;
  const data = bodyOf(error);
  if (!data || data.code !== 'TASK_FUNDING_REQUIRED') return null;
  const fundEndpoint = typeof data.fundEndpoint === 'string' ? data.fundEndpoint : undefined;
  return {
    amount: toNumber(data.amount),
    walletBalance: toNumber(data.walletBalance),
    shortfall: toNumber(data.shortfall),
    fundEndpoint,
    taskId: (typeof data.taskId === 'string' && data.taskId) || taskIdFromEndpoint(fundEndpoint),
  };
}

/** Returns shortfall details when funding the task itself answers 402 INSUFFICIENT_FUNDS. */
export function taskFundingInsufficient(error: unknown): Pick<TaskFundingDetails, 'amount' | 'walletBalance' | 'shortfall'> | null {
  if (!(error instanceof ApiError) || error.status !== 402) return null;
  const data = bodyOf(error);
  if (!data || data.code !== 'INSUFFICIENT_FUNDS') return null;
  return { amount: toNumber(data.amountDue ?? data.amount), walletBalance: toNumber(data.walletBalance), shortfall: toNumber(data.shortfall) };
}

export function taskFundingPrompt(amount: number): string {
  return `To hire, hold ₦${amount.toLocaleString()} in escrow. It is not paid to anyone until the work is done, and it returns to your wallet if you cancel.`;
}
