import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import React from 'react';
import { create, act } from 'react-test-renderer';
import ts from 'typescript';

const require = createRequire(import.meta.url);
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
const tick = () => new Promise(resolve => setImmediate(resolve));

async function sessionFixture() {
  const calls = [], observers = [];
  let stored = { token: 'customer-session', accountType: 'user', user: { _id: 'customer' } };
  let activeToken, auth, finishRegistration;
  const pending = new Promise(resolve => { finishRegistration = resolve; });
  const mocks = {
    'react-native': { Platform: { OS: 'ios' }, AppState: { currentState: 'active', addEventListener: () => ({remove(){}}) } },
    'expo-apple-authentication': { addRevokeListener: () => ({ remove() {} }) },
    '@/lib/api/client': { ApiError: Error, getApiToken: () => activeToken, setApiToken: value => { activeToken = value; }, setAuthRefreshHandler() {}, setAuthActivityHandler() {} },
    '@/lib/push': { watchPushSubscriptionId(callback) { const observer = { callback, stopped: false }; observers.push(observer); return () => { observer.stopped = true; }; } },
    '@/lib/query-client': { queryClient: { removeQueries() {}, async cancelQueries() {} } },
    './apple': {}, './google': {}, './biometrics': {}, './role-session': {},
    './storage': {
      async loadSession() { return stored; }, async loadRefreshToken() { return null; },
      async saveSession(value) { stored = value; }, async saveUser() {}, async saveTokens() {}, async saveSessionActivity() {}, async clearSession() { stored = null; },
    },
    './auth-api': {
      async getProfile() { return { user: stored.user }; },
      async updateNotificationId(...args) { calls.push(['register', ...args]); if (args[0] === 'user') await pending; },
      async removeNotificationId(...args) { calls.push(['detach', ...args]); },
      async logout() { calls.push(['logout']); },
    },
  };
  const source = readFileSync(new URL('../lib/auth/auth-context.tsx', import.meta.url), 'utf8');
  const javascript = ts.transpileModule(source, { compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText;
  const module = { exports: {} };
  new Function('require', 'module', 'exports', javascript)(name => mocks[name] ?? require(name), module, module.exports);
  const { AuthProvider, useAuth } = module.exports;
  function Harness() { auth = useAuth(); return null; }
  let renderer;
  await act(async () => { renderer = create(React.createElement(AuthProvider, null, React.createElement(Harness))); });
  return { calls, observers, get auth() { return auth; }, finishRegistration,
    async close() { finishRegistration(); await act(async () => { await tick(); renderer.unmount(); }); },
  };
}

test('account switches serialize device binding with the originating role and bearer token', async () => {
  const f = await sessionFixture();
  try {
    const original = f.observers.at(-1);
    original.callback('ExponentPushToken[phone]'); await tick();
    await act(async () => { await f.auth.setSession('tasker', 'tasker-session', { _id: 'tasker' }); });
    assert.equal(original.stopped, true);
    original.callback('ExponentPushToken[late_customer]');
    f.observers.at(-1).callback('ExponentPushToken[phone]'); await tick();
    assert.equal(f.calls.length, 1);
    f.finishRegistration(); await tick(); await tick();
    assert.deepEqual(f.calls, [
      ['register', 'user', 'ExponentPushToken[phone]', 'customer-session', 'ios'],
      ['register', 'tasker', 'ExponentPushToken[phone]', 'tasker-session', 'ios'],
    ]);
  } finally { await f.close(); }
});

test('sign-out waits for registration then detaches only this device before clearing the session', async () => {
  const f = await sessionFixture();
  try {
    f.observers.at(-1).callback('ExponentPushToken[phone]'); await tick();
    let logout;
    await act(async () => { logout = f.auth.signOut(); await tick(); });
    f.observers.at(-1).callback('ExponentPushToken[late]'); await tick();
    assert.equal(f.calls.length, 1);
    await act(async () => { f.finishRegistration(); await logout; });
    assert.deepEqual(f.calls, [
      ['register', 'user', 'ExponentPushToken[phone]', 'customer-session', 'ios'],
      ['detach', 'user', 'ExponentPushToken[phone]', 'customer-session'],
      ['logout'],
    ]);
    assert.equal(f.auth.isAuthenticated, false);
  } finally { await f.close(); }
});
