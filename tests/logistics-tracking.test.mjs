import { createRequire } from 'node:module';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
import React from 'react';
import { act, create } from 'react-test-renderer';
import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query';
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
const require = createRequire(import.meta.url);
async function setup(available = true, background = false) {
  const state = { backgroundStarts: 0, backgroundStops: 0, backgroundRunning: false, terminal: false, stage: 'awaiting_pickup', gps: 0, sends: 0, ended: false, auth: { user: { _id: 'rider' }, accountType: 'tasker' }, appState: null };
  const mocks = {
    react: React, '@tanstack/react-query': { useQuery },
    'react-native': { Platform: { OS: 'ios' }, AppState: { currentState: 'active', addEventListener: (_, listener) => { state.appState = listener; return { remove() {} }; } } },
    'expo-location': { Accuracy: { High: 1 }, getBackgroundPermissionsAsync: async () => ({ granted: background, canAskAgain: true }), getForegroundPermissionsAsync: async () => ({ granted: true }), requestForegroundPermissionsAsync: async () => ({ granted: true }), getCurrentPositionAsync: async () => {state.gps++; return { coords: { latitude: 6.5, longitude: 3.3 } };} },
    '@/lib/auth/storage': { prepareBackgroundSession: async () => true },
    '@/lib/delivery-background': {
      deliveryTrackingEnded: async () => state.terminal,
      startBackgroundDelivery: async () => {state.backgroundStarts++;state.backgroundRunning=true;return true;},
      stopBackgroundDelivery: async () => {state.backgroundStops++;state.backgroundRunning=false;},
      finishBackgroundDelivery: async () => {state.terminal=true;state.backgroundRunning=false;},
    },
    '@/lib/auth/auth-context': { useAuth: () => state.auth },
    '@/lib/api/logistics': { logisticsApi: { config: async () => ({ available }), list: async () => ({ data: [{ id: 'delivery', stage: state.stage }] }), action: async () => {state.sends++; if (state.ended) throw { body: { code: 'TRACKING_ENDED' } };} } },
  };
  const module = { exports: {} };
  const code = ts.transpileModule(readFileSync(new URL('../context/DeliveryTrackingContext.tsx', import.meta.url), 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX } }).outputText;
  new Function('require', 'module', 'exports', code)(name => name in mocks ? mocks[name] : require(name), module, module.exports);
  const { DeliveryTrackingProvider } = module.exports;
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } }); let tree;
  const element = () => React.createElement(QueryClientProvider, { client }, React.createElement(DeliveryTrackingProvider, null, React.createElement('Content')));
  const settle = () => act(async () => new Promise(resolve => setTimeout(resolve, 30)));
  await act(async () => { tree = create(element()); }); await settle(); await settle();
  return { state, settle, refresh: async () => {await act(async () => client.invalidateQueries({ queryKey: ['deliveries'] })); await settle();}, rerender: async () => {await act(async () => tree.update(element())); await settle();}, close: async () => {await act(async () => tree.unmount());client.clear();} };
}
test('location is transmitted only after pickup and stops when delivery is marked delivered', async () => {
  const app = await setup(); try {
    assert.equal(app.state.gps, 0); assert.equal(app.state.sends, 0);
    app.state.stage = 'in_transit'; await app.refresh(); assert.equal(app.state.sends, 1);
    app.state.stage = 'awaiting_delivery_confirmation'; await app.refresh();
    await act(async () => app.state.appState('background')); await act(async () => app.state.appState('active')); await app.settle(); assert.equal(app.state.sends, 1);
  } finally { await app.close(); }
});
test('TRACKING_ENDED remains terminal across foreground changes even if an active-list cache is stale', async () => {
  const app = await setup(); try {
    app.state.stage = 'in_transit'; app.state.ended = true; await app.refresh(); assert.equal(app.state.sends, 1);
    await act(async () => app.state.appState('background')); await act(async () => app.state.appState('active')); await app.settle();
    assert.equal(app.state.sends, 1); assert.equal(app.state.gps, 1);
  } finally { await app.close(); }
});
test('switching out of the rider account stops sharing', async () => {
  const app = await setup(); try {
    app.state.stage = 'in_transit'; await app.refresh(); assert.equal(app.state.sends, 1);
    app.state.auth = { user: { _id: 'customer' }, accountType: 'user' }; await app.rerender();
    await act(async () => app.state.appState('background')); await act(async () => app.state.appState('active')); await app.settle(); assert.equal(app.state.sends, 1);
  } finally { await app.close(); }
});

test('an ongoing delivery continues tracking when the category is disabled for new posting', async () => {
  const app = await setup(false);
  try { app.state.stage = 'in_transit'; await app.refresh(); assert.equal(app.state.sends, 1); }
  finally { await app.close(); }
});

test('background service survives Maps/app backgrounding and stops after delivery or role changes', async () => {
  const app = await setup(true, true);
  try {
    app.state.stage = 'in_transit'; await app.refresh();
    assert.equal(app.state.backgroundRunning, true); assert.equal(app.state.gps, 0);
    const stops = app.state.backgroundStops;
    await act(async () => app.state.appState('background')); await app.settle();
    assert.equal(app.state.backgroundRunning, true); assert.equal(app.state.backgroundStops, stops);
    await act(async () => app.state.appState('active')); await app.settle();
    app.state.auth = { user: { _id: 'customer' }, accountType: 'user' }; await app.rerender();
    assert.equal(app.state.backgroundRunning, false);
  } finally { await app.close(); }
});
