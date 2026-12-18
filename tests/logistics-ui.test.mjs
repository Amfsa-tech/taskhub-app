import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import ts from 'typescript';
import React from 'react';
import { act, create } from 'react-test-renderer';
import { QueryClient, QueryClientProvider, useQuery, useQueryClient } from '@tanstack/react-query';
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
const require = createRequire(import.meta.url), root = path.resolve(import.meta.dirname, '..');
function load(file, mocks, cache = new Map()) {
  if (cache.has(file)) return cache.get(file);
  const module = { exports: {} }; const code = ts.transpileModule(readFileSync(path.join(root, file), 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true } }).outputText;
  new Function('require', 'module', 'exports', code)(name => { if (name in mocks) return mocks[name]; if (name.startsWith('@/')) { const file = ['.ts', '.tsx'].map(ext => name.slice(2) + ext).find(file => existsSync(path.join(root, file))); return load(file, mocks, cache); } return require(name); }, module, module.exports);
  cache.set(file, module.exports); return module.exports;
}
const fixture = () => ({ id: 'delivery', taskType: 'logistics', packageItem: 'Sealed documents', description: 'Deliver the sealed documents.', pickup: { address: 'Pickup at the library' }, dropoff: { address: 'Drop off at reception' }, price: 1800, stage: 'posted', status: 'open', eligibility: { canApply: true }, acceptedApplicationId: 'application' });
async function setup(role = 'user', screen = 'app/delivery-details.tsx', available = true) {
  const state = { delivery: fixture(), requests: [], shares: [], routes: [], trackingEnabled: 0, codeReads: 0, listReads: [] };
  const logisticsApi = {
    config: async () => ({ available }), list: async (role, scope, page, filters) => { state.listReads.push({ role, scope, page, filters }); return { data: [], pagination: { pages: 1, page: 1 } }; },
    get: async () => ({ ...state.delivery }), applications: async () => [{ id: 'application', accepted: true, status: 'accepted', message: 'I can handle this delivery.', estimatedDeliveryMinutes: 30, rider: { id: 'rider', firstName: 'Test', lastName: 'Rider', completedDeliveries: 2 } }],
    tracking: async () => ({ live: false }), code: async () => {state.codeReads++;return '000123';}, preview: async () => ({ fee: state.delivery.price, confirmationText: `Confirm the agreed fee of ₦${state.delivery.price}.`, riderName: 'Test Rider' }),
    action: async (id, action, body, method) => {
      state.requests.push({ action, body, method });
      if (action === 'price') state.delivery.price = body.price;
      if (action === 'start') state.delivery.stage = 'awaiting_pickup';
      if (action === 'pickup') state.delivery.stage = 'in_transit';
      if (action === 'delivered') state.delivery.stage = 'awaiting_delivery_confirmation';
      if (action === 'confirm-delivery') { state.delivery.stage = 'awaiting_payment_code'; state.delivery.paymentCode = '000123'; }
      if (action === 'payment-code') state.delivery.stage = 'completed';
      if (action === 'apply') state.delivery.myApplication = { id: 'application', status: 'pending', ...body };
    },
  };
  const models = load('lib/logistics.ts', {});
  const mocks = {
    "@tanstack/react-query": { useQuery, useQueryClient },
    'react-native': { View: 'View', Text: 'Text', TextInput: 'TextInput', Pressable: 'Pressable', ScrollView: 'ScrollView', KeyboardAvoidingView: 'KeyboardAvoidingView', Modal: props => props.visible ? React.createElement('Modal', props, props.children) : null, ActivityIndicator: 'ActivityIndicator', StyleSheet: { create: value => value }, Platform: { OS: 'ios' }, Keyboard: { dismiss() {} }, Linking: { openURL() {} }, Share: { share: async value => state.shares.push(value) }, Alert: { alert() {} } },
    'expo-image': { Image: 'Image' }, 'react-native-safe-area-context': { useSafeAreaInsets: () => ({ top: 0, bottom: 0 }) },
    'expo-router': { useLocalSearchParams: () => ({ id: 'delivery' }), useRouter: () => ({ push: route => state.routes.push(route), replace() {}, back() {}, canGoBack: () => true }) },
    '@/lib/api/logistics': { logisticsApi, ...models }, '@/lib/auth/auth-context': { useAuth: () => ({ user: { _id: 'account' }, accountType: role }) }, '@/components/logistics/delivery-map': { DeliveryMap: () => null },
    '@/context/DeliveryTrackingContext': { useDeliveryTracking: () => ({ enable: async () => {state.trackingEnabled++;}, finish: async () => {}, enableBackground: async () => {}, backgroundEnabled: false, needsSettings: false, error: '' }) },
    '@/lib/api/client': { api: { post: async () => ({}) } }, '@/lib/api/chat': { createOrGetConversation: async body => {state.requests.push({ action: 'chat', body });return { conversation: { _id: 'conversation' } };} },
  };
  const Screen = load(screen, mocks).default;
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } }); let tree;
  await act(async () => { tree = create(React.createElement(QueryClientProvider, { client }, React.createElement(Screen))); });
  const settle = () => act(async () => { await new Promise(resolve => setTimeout(resolve, 25)); }); await settle();
  const button = name => tree.root.findAllByType('Pressable').find(node => node.findAllByType('Text').some(text => text.props.children === name));
  const tap = async name => { const node = button(name); assert.ok(node, `missing button: ${name}`); assert.equal(!!node.props.disabled, false); await act(async () => node.props.onPress()); await settle(); };
  return { state, tree, button, tap, settle, refresh: async () => {await act(async () => client.invalidateQueries({ queryKey: ['delivery'] }));await settle();}, close: async () => {await act(async () => tree.unmount());client.clear();} };
}
test('native Start task has exactly two buttons, price editing reopens confirmation, and the code is shared only after receipt', async () => {
  const app = await setup(); try {
    await app.tap('Start task'); const modal = app.tree.root.findByType('Modal'); assert.equal(modal.findAllByType('Pressable').length, 2);
    await app.tap('Edit price'); const input = app.tree.root.findByProps({ accessibilityLabel: 'Agreed delivery fee (whole naira)' }); await act(async () => input.props.onChangeText('2000'));
    await app.tap('Save price and review'); assert.equal(app.tree.root.findAllByType('Modal').length, 1); assert.equal(app.state.requests.filter(request => request.action === 'start').length, 0);
    // Select the Start task inside confirmation, rather than the offer card behind it.
    const confirm = app.tree.root.findByType('Modal').findAllByType('Pressable').find(node => node.findAllByType('Text').some(text => text.props.children === 'Start task'));
    await act(async () => confirm.props.onPress()); await app.settle(); assert.equal(app.state.requests.find(request => request.action === 'start').body.confirmedFee, 2000); assert.equal(app.state.codeReads, 0);
    app.state.delivery.stage = 'awaiting_delivery_confirmation'; await app.refresh(); await app.tap('Confirm delivery received'); await app.tap('Share code'); assert.match(app.state.shares[0].message, /000123/);
  } finally { await app.close(); }
});
test('native riders use normal offers and chat without a payment or offer-price field', async () => {
  const app = await setup('tasker'); try {
    assert.equal(app.tree.root.findAllByType('TextInput').length, 2, 'message and ETA only');
    const fields = app.tree.root.findAllByType('TextInput'); await act(async () => { fields[0].props.onChangeText('I can deliver these documents safely.'); fields[1].props.onChangeText('2'); }); await app.tap('Send offer'); assert.equal(app.state.requests.length, 0, 'invalid ETA is not posted');
    await act(async () => fields[1].props.onChangeText('30')); await app.tap('Send offer'); assert.deepEqual(app.state.requests[0].body, { message: 'I can deliver these documents safely.', estimatedDeliveryMinutes: 30 });
    await app.tap('Chat with sender'); assert.equal(app.state.requests.at(-1).action, 'chat'); assert.equal(app.state.requests.some(request => /fund|start/.test(request.action)), false);
  } finally { await app.close(); }
});
test('native pickup starts sharing, delivery stops at sender confirmation, and rider redemption never reveals the sender code', async () => {
  const app = await setup('tasker'); try {
    app.state.delivery.stage = 'awaiting_pickup'; await app.refresh(); await app.tap('Confirm pickup'); assert.equal(app.state.trackingEnabled, 1);
    await app.tap('Mark delivered'); assert.equal(app.button('Receive payment'), undefined);
    app.state.delivery.stage = 'awaiting_payment_code'; app.state.delivery.paymentCode = '000123'; await app.refresh(); assert.equal(app.button('Share code'), undefined); assert.equal(app.state.codeReads, 0);
    const input = app.tree.root.findByProps({ accessibilityLabel: 'Enter payment code' }); await act(async () => input.props.onChangeText('000123')); await app.tap('Receive payment'); assert.deepEqual(app.state.requests.at(-1).body, { code: '000123' });
  } finally { await app.close(); }
});

test('delivery workspaces retain two current-work tabs and separate history for customers and riders', async () => {
  for (const role of ['user', 'tasker']) {
    const app = await setup(role, 'app/deliveries.tsx');
    try {
      if (role === 'tasker') await app.tap('My deliveries');
      assert.equal(app.tree.root.findAllByProps({ accessibilityRole: 'tab' }).length, 2);
      await app.tap('Delivery history'); assert.equal(app.tree.root.findAllByProps({ accessibilityRole: 'tab' }).length, 0);
      await app.tap('Back to deliveries'); assert.equal(app.tree.root.findAllByProps({ accessibilityRole: 'tab' }).length, 2);
    } finally { await app.close(); }
  }
});

test('temporarily disabled posting never hides existing deliveries or their history', async () => {
  const app = await setup('user', 'app/deliveries.tsx', false);
  try { assert.equal(Boolean(app.button('Post a delivery')), false); await app.tap('Delivery history'); assert.ok(app.button('Back to deliveries')); }
  finally { await app.close(); }
});

test('delivery filters stay compact and apply drafts explicitly without requesting a feed on every keystroke', async () => {
  const app = await setup('tasker', 'app/deliveries.tsx');
  try {
    await app.tap('Filters');
    await act(async () => app.tree.root.findByProps({ accessibilityLabel: 'City' }).props.onChangeText('Lagos'));
    const before = app.state.listReads.length;
    await app.tap('Close'); await app.tap('Filters'); assert.equal(app.tree.root.findByProps({ accessibilityLabel: 'City' }).props.value, '');
    await act(async () => app.tree.root.findByProps({ accessibilityLabel: 'City' }).props.onChangeText('Lagos')); assert.equal(app.state.listReads.length, before);
    await app.tap('Apply filters'); assert.equal(app.state.listReads.at(-1).filters.city, 'Lagos');
    await app.tap('Filters (1)'); await app.tap('Clear all'); await app.tap('Apply filters'); assert.equal(app.state.listReads.at(-1).filters.city, '');
  } finally { await app.close(); }
});
