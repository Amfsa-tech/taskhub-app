import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
const module = { exports: {} };
const code = ts.transpileModule(readFileSync(new URL('../lib/task-address.ts', import.meta.url), 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText;
new Function('module', 'exports', code)(module, module.exports);
const { writtenAddress, saveTaskAddressIfMissing } = module.exports;

test('written addresses stay unrestricted while legacy GPS text is hidden', () => {
  for (const value of ['4.8978331, 6.906685', 'Lat: 4.8, Lng: 6.9', '(0, 0)', undefined, {}]) assert.equal(writtenAddress(value), '');
  for (const value of ['Àgbàlá #2 / beside St. Mary’s 🏠', '12, 14 Main Road', 'Zik Hall']) assert.equal(writtenAddress(`  ${value}  `), value);
});

test('saving a task address is opt-in, refreshes the profile and preserves an existing written address', async () => {
  const writes = []; let reads = 0;
  const read = async () => { reads++; return { address: '4.8978331, 6.906685' }; };
  const write = async address => writes.push(address);
  assert.equal(await saveTaskAddressIfMissing(false, 'Zik Hall', read, write), 'skipped');
  assert.equal(reads, 0);
  assert.equal(await saveTaskAddressIfMissing(true, '4.8,6.9', read, write), 'skipped');
  assert.equal(reads, 0);
  assert.equal(await saveTaskAddressIfMissing(true, '  Zik Hall  ', read, write), 'saved');
  assert.deepEqual(writes, ['Zik Hall']);
  assert.equal(await saveTaskAddressIfMissing(true, 'Another task destination', async () => ({ address: 'Already saved elsewhere' }), write), 'skipped');
  assert.deepEqual(writes, ['Zik Hall']);
});

test('optional profile failures are reported without throwing or retrying task creation', async () => {
  assert.equal(await saveTaskAddressIfMissing(true, 'Zik Hall', async () => { throw new Error('offline'); }, async () => assert.fail('must not write')), 'failed');
  let writes = 0;
  assert.equal(await saveTaskAddressIfMissing(true, 'Zik Hall', async () => ({}), async () => { writes++; throw new Error('save rejected'); }), 'failed');
  assert.equal(writes, 1);
});
