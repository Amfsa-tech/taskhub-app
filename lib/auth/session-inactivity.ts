export const SESSION_INACTIVITY_MS = 7 * 24 * 60 * 60 * 1000;

export function sessionInactiveSince(value: string | null, now = Date.now()) {
  const lastActive = Number(value);
  // Existing installs acquire the activity marker on their next active launch.
  return value !== null && Number.isFinite(lastActive) && lastActive > 0 && now - lastActive >= SESSION_INACTIVITY_MS;
}
