import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import ts from 'typescript';
const require = createRequire(import.meta.url), root = path.resolve(import.meta.dirname, '..');
function load(file, mocks = {}, cache = new Map()) {
  file = file.replaceAll('\\', '/');
  if (cache.has(file)) return cache.get(file);
  const code = ts.transpileModule(readFileSync(path.join(root, file), 'utf8'), { fileName: file, compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2020 } }).outputText;
  const module = { exports: {} };
  new Function('require','module','exports',code)(name => {
    if (name in mocks) return mocks[name];
    if (name.startsWith('@/') || name.startsWith('.')) {
      const base = name.startsWith('@/') ? name.slice(2) : path.join(path.dirname(file), name);
      const source = ['.ts','.tsx'].map(ext => base + ext).find(f => existsSync(path.join(root,f)));
      if (source) return load(source,mocks,cache);
    }
    return require(name);
  },module,module.exports);
  cache.set(file,module.exports);return module.exports;
}

test('only tasker KYC rejections offer verification, not customer hiring or unrelated errors', () => {
  const { isIdentityRequiredError } = load('lib/task-kyc.ts');
  for (const error of [
    { status: 403, body: { code: 'KYC_REQUIRED_FOR_CATEGORY' } },
    { status: 403, data: { code: 'KYC_REQUIRED_FOR_CATEGORY' } },
    { status: 403, message: 'Identity verification required to perform this action' },
    { status: 403, message: 'Verify your identity to bid on in-person tasks' },
  ]) assert.equal(isIdentityRequiredError(error), true);
  for (const error of [null, new Error('Network error'), { status: 403, message: 'Email verification required' },
    { status: 403, message: 'Only identity-verified taskers can be invited or hired for in-person tasks.' },
    { status: 500, message: 'Identity verification required to perform this action' }]) assert.equal(isIdentityRequiredError(error), false);
});
test('pending referral counts are real non-negative counts, with older responses supported', () => {
  const { parseMyReferrals } = load('lib/referrals.ts');
  const data = { referralCode: 'JOIN123', referralLink: 'https://example.invalid/join', shareMessage: 'Join TaskHub', accountType: 'Tasker', totalReferrals: 2, taskerReferrals: 1, userReferrals: 1 };
  assert.equal(parseMyReferrals({ data: { ...data, pendingReferrals: 3 } }).pendingReferrals, 3);
  assert.equal(parseMyReferrals({ data }).pendingReferrals, undefined);
  for (const value of [-1, '3', 1.5, null]) assert.throws(() => parseMyReferrals({ ...data, pendingReferrals: value }));
});

test('device header uses marketing iPhone names and deduplicates Android makes', () => {
  for (const [os, brand, model, expected] of [
    ['ios','Apple','iPhone 13','iPhone 13'], ['ios','Apple','iPhone14,5','iPhone'],
    ['android','TECNO','KF6','TECNO KF6'], ['android','TECNO','TECNO KF6','TECNO KF6'],
    ['android','Samsung','SM-A515F','Samsung SM-A515F'],
  ]) {
    const device = load('lib/device-model.ts', { 'react-native': { Platform: { OS: os } }, 'react-native-device-info': { getModel: () => model, getBrand: () => brand } });
    assert.equal(device.getSignInDeviceModel(), expected);
  }
  const unavailable = load('lib/device-model.ts', { 'react-native': { Platform: { OS: 'ios' } }, 'react-native-device-info': { getModel() { throw new Error('not linked'); } } });
  assert.equal(unavailable.getSignInDeviceModel(), 'iPhone');
});
test('all sign-in exchanges send device headers and authenticated listings keep bearer tokens', async () => {
  const original = globalThis.fetch, calls = [];
  const mocks = {
    '@/lib/config': { API_BASE_URL: 'https://api.example.invalid' },
    '@/lib/support-context': { getSupportScope: () => '', captureSupportRequest() {}, clearSupportIssue() {} },
    'react-native': { Platform: { OS: 'ios' } },
    'react-native-device-info': { getModel: () => 'iPhone 13', getBrand: () => 'Apple' },
  };
  const cache = new Map(), { api, setApiToken } = load('lib/api/client.ts', mocks, cache);
  globalThis.fetch = async (url, options) => { calls.push([url, options]); return new Response(JSON.stringify({ status: 'success', tasks: [], categories: [] }), { status: 200 }); };
  try {
    setApiToken('tasker-session');
    for (const path of ['user-login','tasker-login','google','apple','google/complete-signup','social/complete-signup','biometrics/login']) {
      await api.post('/api/auth/' + path, {}, { auth: false });
      assert.equal(calls.at(-1)[1].headers['X-Device-Model'], 'iPhone 13');
      assert.equal(calls.at(-1)[1].headers.Authorization, undefined);
    }
    await load('lib/api/categories.ts', mocks, cache).getCategories();
    await load('lib/api/tasks.ts', mocks, cache).getTasks();
    for (const [,options] of calls.slice(-2)) {
      assert.equal(options.headers.Authorization, 'Bearer tasker-session');
      assert.equal(options.headers['X-Device-Model'], undefined);
    }
  } finally { globalThis.fetch = original; setApiToken(null); }
});
test('identity-required alert preserves the message and opens verification only on request', () => {
  let alert, opened = 0;
  const { showTaskActionError } = load('lib/task-identity-alert.ts', { 'react-native': { Alert: { alert: (...args) => { alert = args; } } } });
  const error = Object.assign(new Error('Verify your identity to bid on in-person tasks'), { status: 403, code: 'KYC_REQUIRED_FOR_CATEGORY' });
  showTaskActionError('Could not bid', error, () => opened++);
  assert.equal(alert[1], error.message); assert.equal(opened, 0);
  alert[2][1].onPress(); assert.equal(opened, 1);
  showTaskActionError('Could not bid', new Error('Offline'), () => opened++);
  assert.equal(alert[2], undefined);
});

test('wallet guidance reads authoritative verification and keeps retry and identity actions usable', () => {
  let query = { data: { data: { isVerified: false } } }, routes = [], retries = 0;
  const { PayoutVerificationNotice } = load('components/taskhub/payout-verification-notice.tsx', {
    'react-native': { View: 'View', Text: 'Text', Pressable: 'Pressable', StyleSheet: { create: value => value } },
    'expo-router': { useRouter: () => ({ push: route => routes.push(route) }) },
    '@/lib/api/queries': { useVerificationStatus: () => query },
  });
  let notice = PayoutVerificationNotice();
  assert.match(JSON.stringify(notice), /Verify your identity to withdraw/);
  notice.props.children.at(-1).props.onPress();assert.deepEqual(routes, ['/nin-verification']);
  query = { isError: true, refetch: () => retries++ };notice = PayoutVerificationNotice();
  notice.props.children.at(-1).props.onPress();assert.equal(retries,1);
  query = { isPending: true };assert.match(JSON.stringify(PayoutVerificationNotice()), /Checking verification status/);
  query = { data: { data: { isVerified: true } } };assert.equal(PayoutVerificationNotice(),null);
});

test('device headers are plain text and capped at 60 characters on both platforms', () => {
  for (const os of ['ios', 'android']) {
    const { signInDeviceHeaders } = load('lib/device-model.ts', {
      'react-native': { Platform: { OS: os } },
      'react-native-device-info': { getModel: () => 'Phone\r\n\0' + 'X'.repeat(100), getBrand: () => 'Brand\n' },
    });
    const header = signInDeviceHeaders('/api/auth/user-login', 'POST')['X-Device-Model'];
    assert.equal(header.length, 60);
    assert.doesNotMatch(header, /[\x00-\x1f\x7f]/);
    assert.deepEqual(signInDeviceHeaders('/api/tasks', 'GET'), {});
  }
});
