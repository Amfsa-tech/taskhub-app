type ProfileName = { firstName?: string; lastName?: string; fullName?: string; name?: string } | null | undefined;
const clean = (value?: string) => typeof value === 'string' ? value.trim().replace(/\s+/g, ' ') : '';
export function profileNameParts(profile: ProfileName) {
  const [legacyFirst = '', ...legacyLast] = clean(profile?.fullName || profile?.name).split(' ');
  const firstName = clean(profile?.firstName) || legacyFirst;
  const lastName = clean(profile?.lastName) || legacyLast.join(' ');
  return { firstName, lastName, fullName: [firstName, lastName].filter(Boolean).join(' ') };
}
