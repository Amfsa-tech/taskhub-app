import { taskDeadlineDate } from './task-deadline';
export type SharedTask = { _id: string; title?: string; budget?: number; deadline?: string | null };
export function taskShareContent(task: SharedTask) {
  const title = task.title?.replace(/\u2014/g, ' ').trim() || 'A task on TaskHub';
  const deadline = task.deadline ? taskDeadlineDate(task.deadline) : null;
  const budget = typeof task.budget === 'number' && Number.isFinite(task.budget) ? ` Budget: ₦${task.budget.toLocaleString('en-NG')}.` : '';
  const text = `Know someone who can help with ${title}? Explore this task on TaskHub.${budget}${deadline ? ` Bidding deadline: ${deadline}.` : ''}`;
  const url = `https://ngtaskhub.com/tasks/${encodeURIComponent(task._id)}`;
  return { title, text, url };
}
export function taskShareUrl(channel: 'whatsapp' | 'x' | 'linkedin', task: SharedTask) {
  const { text, url } = taskShareContent(task);
  if (channel === 'whatsapp') return `https://wa.me/?text=${encodeURIComponent(`${text}\n${url}`)}`;
  if (channel === 'x') return `https://twitter.com/intent/tweet?text=${encodeURIComponent(text)}&url=${encodeURIComponent(url)}`;
  return `https://www.linkedin.com/sharing/share-offsite/?url=${encodeURIComponent(url)}`;
}
