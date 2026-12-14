import { Alert } from 'react-native';
import { fundTask } from '@/lib/api/tasks';
import { taskFundingRequired, taskFundingInsufficient, taskFundingPrompt, type TaskFundingDetails } from '@/lib/task-funding';

interface FundingPromptOptions {
  /** Called after the task is funded so the caller can retry/refresh. */
  onFunded?: () => void;
  /** Called when the wallet needs topping up first (route the user to the wallet). */
  onTopUp: (shortfall: number) => void;
}

async function secure(details: TaskFundingDetails, opts: FundingPromptOptions) {
  if (!details.taskId) {
    opts.onTopUp(details.shortfall || details.amount);
    return;
  }
  try {
    await fundTask(details.taskId);
    Alert.alert('Payment secured', 'Please try that again.');
    opts.onFunded?.();
  } catch (error) {
    const short = taskFundingInsufficient(error);
    if (short) {
      opts.onTopUp(short.shortfall || details.amount);
    } else {
      Alert.alert('Could not secure payment', error instanceof Error ? error.message : 'Please try again.');
    }
  }
}

function showFundingPrompt(details: TaskFundingDetails, opts: FundingPromptOptions) {
  const needsTopUp = details.shortfall > 0 || !details.taskId;
  const lines = [
    taskFundingPrompt(details.amount),
    '',
    `Wallet balance: ₦${details.walletBalance.toLocaleString()}`,
  ];
  if (details.shortfall > 0) lines.push(`Top up needed: ₦${details.shortfall.toLocaleString()}`);

  Alert.alert('Secure your task', lines.join('\n'), [
    { text: 'Not now', style: 'cancel' },
    needsTopUp
      ? { text: `Top up ₦${details.shortfall.toLocaleString()}`, onPress: () => opts.onTopUp(details.shortfall) }
      : { text: `Secure (₦${details.amount.toLocaleString()})`, onPress: () => void secure(details, opts) },
  ]);
}

/**
 * When an action fails with 402 TASK_FUNDING_REQUIRED, show the funding prompt and return true.
 * Otherwise return false so the caller handles the error normally.
 */
export function handleTaskFundingError(error: unknown, opts: FundingPromptOptions): boolean {
  const details = taskFundingRequired(error);
  if (!details) return false;
  showFundingPrompt(details, opts);
  return true;
}
