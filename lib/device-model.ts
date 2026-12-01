/** Marketing model only. Never use getDeviceId(), which returns iPhone hardware codes. */
export function getSignInDeviceModel(): string | undefined {
  let platform: string | undefined;
  try {
    platform = require('react-native').Platform.OS;
    if (platform !== 'ios' && platform !== 'android') return undefined;
    // Older binaries must still be able to sign in if this native module is unavailable.
    const module = require('react-native-device-info');
    const device = module.default ?? module;
    const clean = (value: unknown) => typeof value === 'string'
      ? value.replace(/[\r\n\x00-\x1f\x7f]/g, '').trim() : '';
    const model = clean(device.getModel());
    if (platform === 'ios') return (model && !/^iPhone\d+,\d+$/i.test(model) ? model : 'iPhone').slice(0, 60);
    const brand = clean(device.getBrand());
    return [brand && !model.toLowerCase().includes(brand.toLowerCase()) ? brand : '', model]
      .filter(Boolean).join(' ').slice(0, 60) || 'Android';
  } catch {
    return platform === 'ios' ? 'iPhone' : platform === 'android' ? 'Android' : undefined;
  }
}

export function signInDeviceHeaders(path: string, method: string): Record<string, string> {
  if (method !== 'POST' || !/^\/api\/auth\/(?:user-login|tasker-login|google(?:\/complete-signup)?|apple|social\/complete-signup|biometrics\/login)\/?$/.test(path)) return {};
  const model = getSignInDeviceModel();
  return model ? { 'X-Device-Model': model } : {};
}
