const normalize = (value: string) => value.trim().replace(/\s+/g, ' ').replace(/[.!?]+$/, '').toLowerCase();
// Recognize an old seeded description solely to prevent it becoming a default again.
const legacyDemo = normalize('I need my assignment printed and delivered to Zik Hall. Please ensure it is done promptly');
export function requireTaskDescription(value: unknown): string {
  if (typeof value !== 'string' || value.trim().length < 20) throw new Error('Describe your task in at least 20 characters.');
  if (normalize(value) === legacyDemo) throw new Error('Please write your own task description instead of the sample assignment text.');
  return value.trim();
}
export function taskPosterId(task: { user?: unknown; creator?: unknown; postedBy?: unknown }): string {
  const value = task.user || task.creator || task.postedBy;
  return typeof value === 'string' ? value : value && typeof value === 'object' ? String((value as { _id?: string; id?: string })._id || (value as { id?: string }).id || '') : '';
}
