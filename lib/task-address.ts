/** Accept free-form written addresses, but never present a GPS pair as an address. */
export function writtenAddress(value: unknown): string {
  if (typeof value !== 'string') return '';
  const text = value.trim();
  const pair = text.match(/^\(?\s*(?:lat(?:itude)?\s*[:=]?\s*)?([+-]?\d+(?:\.\d+)?)\s*[,;]\s*(?:(?:lon(?:gitude)?|lng)\s*[:=]?\s*)?([+-]?\d+(?:\.\d+)?)\s*\)?$/i);
  return pair && Math.abs(Number(pair[1])) <= 90 && Math.abs(Number(pair[2])) <= 180 ? '' : text;
}

export async function saveTaskAddressIfMissing(
  selected: boolean, address: string,
  readProfile: () => Promise<{ address?: unknown }>,
  writeAddress: (address: string) => Promise<unknown>,
): Promise<'skipped' | 'saved' | 'failed'> {
  const text = writtenAddress(address);
  if (!selected || !text) return 'skipped';
  try {
    // Refresh before writing so an address added elsewhere is preserved.
    const latest = await readProfile();
    if (writtenAddress(latest.address)) return 'skipped';
    await writeAddress(text);
    return 'saved';
  } catch {
    // This optional profile write must never turn an already-posted task into a retry.
    return 'failed';
  }
}
