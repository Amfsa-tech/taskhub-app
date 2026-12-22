import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
const module = { exports: {} };
const source = ts.transpileModule(readFileSync(new URL('../lib/delivery-location.ts', import.meta.url), 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
new Function('module', 'exports', source)(module, module.exports);
const { ADDRESS_GUIDANCE, LOCATION_GUIDANCE, AddressLookupError, locationFailureMessage } = module.exports;

test('address guidance explains the minimum and manual alternative', () => {
  assert.match(ADDRESS_GUIDANCE, /at least 5 characters/);
  assert.match(LOCATION_GUIDANCE, /turn on.*location services.*allow location access/i);
  assert.match(LOCATION_GUIDANCE, /type.*address manually/);
});
test('permission, disabled location and timeouts offer actionable recovery', () => {
  assert.match(locationFailureMessage({ code: 1 }), /browser settings.*type the address manually/);
  assert.match(locationFailureMessage({ code: 'E_LOCATION_UNAUTHORIZED' }, true), /TaskHub.*device settings/);
  assert.match(locationFailureMessage({ code: 2 }), /Turn on.*location services/);
  assert.match(locationFailureMessage({ code: 3 }), /took too long.*type the address manually/);
});
test('provider failures never expose technical errors or prevent manual entry', () => {
  for (const error of [new Error('GEOCODER_GEOCODE: REQUEST_DENIED: internal provider detail'), { code: 'REQUEST_DENIED' }, new Error('native provider unavailable')]) {
    const message = locationFailureMessage(error);
    assert.doesNotMatch(message, /REQUEST_DENIED|GEOCODER|internal provider|browser settings/);
    assert.match(message, /full address.*without using the map/);
  }
  assert.equal(locationFailureMessage(new AddressLookupError('Address not found. Type the full address.')), 'Address not found. Type the full address.');
});
