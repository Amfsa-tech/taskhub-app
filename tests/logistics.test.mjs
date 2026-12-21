import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
import React from 'react';
import { act, create } from 'react-test-renderer';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
function load(file, mocks = {}) { const module = { exports: {} }; const code = ts.transpileModule(readFileSync(new URL(`../${file}`, import.meta.url), 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } }).outputText; new Function('require', 'module', 'exports', code)(name => name in mocks ? mocks[name] : name === 'react' ? React : name === '@tanstack/react-query' ? { useQuery: argumentsUnused, useQueryClient: argumentsUnused } : undefined, module, module.exports); return module.exports; }
function argumentsUnused() { throw new Error('Query hooks were not injected.'); }
const model = load('lib/logistics.ts');
const config = { available: true, minFee: 500, maxFee: 1000000 };
const input = { packageItem: 'Documents', description: 'Deliver the sealed documents.', pickup: { address: 'A full pickup address' }, dropoff: { address: 'A full drop-off address' }, price: 1800, senderPhone: '08012345678', recipientPhone: '+234 801 234 5679' };
test('delivery validation permits written addresses and enforces paired real coordinates and whole-naira bounds', () => {
  assert.deepEqual(model.validateDelivery(input, config), {});
  assert.ok(model.validateDelivery({ ...input, description: ' ' }, config).description);
  assert.ok(model.validateDelivery({ ...input, price: 1800.5 }, config).price);
  assert.ok(model.validateDelivery({ ...input, price: 100 }, config).price);
  assert.ok(model.validateDelivery(input, { ...config, available: false }).form);
  assert.ok(model.validateDelivery({ ...input, pickup: { address: 'A written address', latitude: 6 } }, config).pickup);
  assert.equal(model.validCoordinates({ latitude: 0, longitude: 0 }), true);
  assert.equal(model.validCoordinates({ latitude: 91, longitude: 0 }), false);
  assert.equal(model.isTrackingStage('in_transit'), true); assert.equal(model.isTrackingStage('awaiting_payment_code'), false);
});
import { useQuery, useQueryClient } from '@tanstack/react-query';
async function setup(role = 'user') {
  const state = { delivery: { ...input, id: 'delivery', stage: 'posted', acceptedApplicationId: 'application' }, failure: null, calls: [], previewFee: 1800, codeReads: 0, trackingReads: 0 };
  const api = {
    get: async () => state.delivery, applications: async () => [], tracking: async () => {state.trackingReads++; return { live: false };}, code: async () => {state.codeReads++;return '000123';},
    preview: async () => ({ fee: state.previewFee, riderName: 'Rider', confirmationText: 'Confirm the agreed fee.' }),
    action: async (...args) => { state.calls.push(args); if (state.failure) throw { message: 'Backend explanation', body: state.failure, data: state.failure }; if (args[1] === 'start') state.delivery = { ...state.delivery, stage: 'awaiting_pickup' }; },
  };
  const { useDelivery } = load('hooks/use-delivery.ts', { react: React, '@tanstack/react-query': { useQuery, useQueryClient }, '@/lib/api/logistics': { logisticsApi: api, isTrackingStage: model.isTrackingStage } });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 }, mutations: { retry: false } } }); let value;
  function Harness() { value = useDelivery('delivery', 'owner', role); return null; }
  let tree; await act(async () => { tree = create(React.createElement(QueryClientProvider, { client }, React.createElement(Harness))); });
  const settle = () => act(async () => { await new Promise(resolve => setTimeout(resolve, 20)); }); await settle();
  return { state, value: () => value, settle, close: async () => { await act(async () => tree.unmount()); client.clear(); } };
}
test('accepting an offer never starts payment; starting requires the current server preview fee', async () => {
  const app = await setup(); try {
    await act(async () => app.value().run('applications/application/accept'));
    assert.deepEqual(app.state.calls.map(call => call[1]), ['applications/application/accept']);
    await act(async () => app.value().openStart()); assert.equal(app.value().preview.fee, 1800);
    await act(async () => app.value().run('start', { confirmedFee: app.value().preview.fee })); await app.settle();
    assert.equal(app.value().delivery.stage, 'awaiting_pickup'); assert.equal(app.value().preview, null);
  } finally { await app.close(); }
});
test('changed fees need a new confirmation and insufficient funds never trigger an automatic charge', async () => {
  const app = await setup(); try {
    await act(async () => app.value().openStart()); app.state.previewFee = 2200; app.state.failure = { code: 'PRICE_CHANGED' };
    await act(async () => app.value().run('start', { confirmedFee: 1800 })); assert.equal(app.value().preview.fee, 2200); assert.match(app.value().error, /confirm again/); assert.equal(app.state.calls.length, 1);
    app.state.failure = { code: 'INSUFFICIENT_FUNDS' }; await act(async () => app.value().run('start', { confirmedFee: 2200 })); assert.equal(app.value().needsFunds, true); assert.equal(app.value().preview, null); assert.equal(app.state.calls.length, 2);
    app.state.failure = null; await act(async () => app.value().openStart()); assert.equal(app.state.calls.length, 2, 'returning from funding only reopens confirmation');
  } finally { await app.close(); }
});
test('wrong payment codes show attempts, lockout disables retries, and riders never fetch the sender code', async () => {
  const app = await setup('tasker'); try {
    app.state.delivery = { ...app.state.delivery, stage: 'awaiting_payment_code' }; await act(async () => app.value().refresh()); await app.settle();
    app.state.failure = { code: 'INVALID_PAYMENT_CODE', attemptsLeft: 3 }; await act(async () => app.value().run('payment-code', { code: '000000' })); assert.match(app.value().error, /3 attempts remaining/);
    app.state.failure = { code: 'PAYMENT_CODE_LOCKED', lockedUntil: new Date(Date.now() + 1_800_000).toISOString() }; await act(async () => app.value().run('payment-code', { code: '000000' })); assert.equal(app.value().codeLocked, true); assert.equal(app.state.codeReads, 0);
  } finally { await app.close(); }
});

test('delivery requires both contact numbers before proceeding', () => {
  for (const field of ['senderPhone', 'recipientPhone']) {
    for (const value of [undefined, '', '   ']) {
      assert.ok(model.validateDelivery({ ...input, [field]: value }, config)[field]);
    }
  }
  assert.deepEqual(model.validateDelivery({ ...input, recipientName: '' }, config), {});
});
