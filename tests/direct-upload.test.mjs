import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
const mobile = readFileSync(new URL('../package.json', import.meta.url), 'utf8').includes('taskhub-app');
function load(mocks) {
  const code = ts.transpileModule(readFileSync(new URL('../lib/direct-upload.ts', import.meta.url), 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const module = { exports: {} };
  new Function('require', 'module', 'exports', code)(name => mocks[name], module, module.exports); return module.exports;
}
class NativeForm { values = []; append(key, value) { this.values.push([key, value]); } get(key) { return this.values.find(value => value[0] === key)?.[1]; } }
const upload = { public_id: 'taskhub/tasks/account/photo', version: 1, signature: 'a'.repeat(40) };
test('signed uploads send bytes only to Cloudinary and preserve the full provider response', async () => {
  const previous = { fetch: globalThis.fetch, FormData: globalThis.FormData }; const requests = [], signs = []; let scope = 'owner:/post-task';
  const sign = async (path, body) => { signs.push({ path, body: mobile ? body : JSON.parse(body.body) }); return { data: { maxFileBytes: 20_000_000, slots: [{ name: 'photo.jpg', publicId: upload.public_id, uploadUrl: 'https://api.cloudinary.com/v1_1/example/image/upload', params: { public_id: upload.public_id, api_key: 'public-key', signature: 'signed-slot', overwrite: false } }] } }; };
  const client = load({ '@/lib/support-context': { getSupportScope: () => scope }, '@/lib/api/client': { api: { post: sign } }, '@/lib/api': { apiData: sign } });
  globalThis.fetch = async (url, init) => { requests.push({ url, init }); return { ok: true, json: async () => ({ ...upload, secure_url: 'https://res.cloudinary.com/example/photo.jpg', bytes: 10 }) }; };
  try {
    let result;
    if (mobile) { globalThis.FormData = NativeForm; result = await client.uploadFiles('task_image', [{ uri: 'file:///photo.jpg', name: 'photo.jpg', type: 'image/jpeg', size: 10 }]); }
    else { const form = new FormData(); form.set('images', new File(['image'], 'photo.jpg', { type: 'image/jpeg' })); form.set('description', 'A real description'); result = await client.directUploadForm(form, 'task_image', 'images'); assert.equal(form.getAll('images').length, 1, 'original draft remains retryable'); assert.equal(result.get('description'), 'A real description'); assert.equal(result.has('images'), false); result = JSON.parse(result.get('uploads')); }
    assert.deepEqual(signs[0], { path: '/api/uploads/sign', body: { purpose: 'task_image', files: [{ name: 'photo.jpg' }] } });
    assert.equal(requests.length, 1); assert.match(requests[0].url, /^https:\/\/api.cloudinary.com\//); assert.equal(requests[0].init.headers, undefined, 'TaskHub bearer is never forwarded');
    assert.equal(requests[0].init.body.get('overwrite'), 'false'); assert.equal(result[0].signature, upload.signature); assert.equal(result[0].bytes, 10);
  } finally { Object.assign(globalThis, previous); }
});
for (const kind of ['external-host', 'oversize', 'provider-error', 'wrong-reference', 'account-switch', 'invalid-json']) test(`signed uploads stop safely on ${kind}`, async () => {
  const previous = { fetch: globalThis.fetch, FormData: globalThis.FormData }; let scope = 'owner:/profile', fetched = false;
  const sign = async () => ({ data: { maxFileBytes: kind === 'oversize' ? 1 : 20_000_000, slots: [{ publicId: upload.public_id, uploadUrl: kind === 'external-host' ? 'https://evil.invalid/upload' : 'https://api.cloudinary.com/v1_1/example/image/upload', params: {} }] } });
  const client = load({ '@/lib/support-context': { getSupportScope: () => scope }, '@/lib/api/client': { api: { post: sign } }, '@/lib/api': { apiData: sign } });
  globalThis.fetch = async () => { fetched = true; if (kind === 'account-switch') scope = 'other:/profile'; return { ok: kind !== 'provider-error', status: 413, json: async () => { if (kind === 'invalid-json') throw new SyntaxError('not JSON'); return kind === 'wrong-reference' ? { ...upload, public_id: 'other-account' } : upload; } }; };
  try {
    if (mobile) { globalThis.FormData = NativeForm; await assert.rejects(client.uploadFiles('profile_picture', [{ uri: 'file:///photo.jpg', name: 'photo.jpg', type: 'image/jpeg', size: 5 }])); }
    else { const form = new FormData(); form.set('profilePicture', new File(['image'], 'photo.jpg')); await assert.rejects(client.directUploadForm(form, 'profile_picture', 'profilePicture')); assert.ok(form.get('profilePicture'), 'failed upload does not destroy the selected file'); }
    if (['external-host', 'oversize'].includes(kind)) assert.equal(fetched, false);
  } finally { Object.assign(globalThis, previous); }
});
