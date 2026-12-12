import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import ts from 'typescript';
const require=createRequire(import.meta.url);
function load(mocks={},platform='ios') {
 const helper={exports:{}};new Function('module','exports',ts.transpileModule(readFileSync('lib/qoreid-input.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText)(helper,helper.exports);
 mocks={'@/lib/qoreid-input':helper.exports,...mocks};
 const code=ts.transpileModule(readFileSync('lib/native-kyc.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020}}).outputText;
 const module={exports:{}};
 new Function('require','module','exports',code)(name=>name==='react-native'?{Platform:{OS:platform}}:name in mocks?mocks[name]:(()=>{throw Error('Native module missing')})(),module,module.exports);
 return module.exports;
}
test('Didit uses a backend token or the documented HTTPS session URL only',()=>{
 const {diditSessionToken}=load();
 assert.equal(diditSessionToken({sessionToken:'token'}),'token');
 assert.equal(diditSessionToken({url:'https://verify.didit.me/session/abc_123-xyz?language=en'}),'abc_123-xyz');
 for(const url of ['https://evil.test/session/token','http://verify.didit.me/session/token','https://verify.didit.me.evil.test/session/token','https://name@verify.didit.me/session/token','https://verify.didit.me/workflows/id','not-a-url'])assert.throws(()=>diditSessionToken({url}),/not compatible/);
});
for(const type of ['completed','cancelled','failed'])test(`Didit ${type} is returned as a capture outcome, not identity approval`,async()=>{
 let seen;
 const {prepareNativeKyc}=load({'@didit-protocol/sdk-react-native':{startVerification:async(...args)=>{seen=args;return{type,session:{status:'Approved'}}}}});
 const capture=prepareNativeKyc('didit');
 if(type==='failed')await assert.rejects(()=>capture.launch({sessionToken:'token'}),/could not finish/);
 else assert.equal(await capture.launch({sessionToken:'token'}),type);
 assert.equal(seen[0],'token');assert.equal(seen[1].loggingEnabled,false);
});
test('Android QoreID initialization is not completion; terminal capture unsubscribes',async()=>{
 let callback,payload,removals=0;
 const {prepareNativeKyc}=load({'@qore-id/react-native-qoreid-sdk':{QoreIdSdk:{events:cb=>{callback=cb;return()=>removals++},launch:data=>{payload=data}}}},'android');
 const capture=prepareNativeKyc('qoreid');let settled=false;
 const promise=capture.launch({sdkSessionToken:'single-use-token'}).then(r=>{settled=true;return r});
 callback({event:'SESSION_RESULT'});await Promise.resolve();assert.equal(settled,false);
 assert.deepEqual(payload,{sessionToken:'single-use-token'});
 callback({event:'SUCCESS_RESULT'});assert.equal(await promise,'completed');assert.equal(removals,1);capture.dispose();assert.equal(removals,1);
});
test('QoreID preparation timeout ends at SDK initialization, never during capture',async t=>{
 t.mock.timers.enable({apis:['setTimeout']});let callback;
 const {prepareNativeKyc}=load({'@qore-id/react-native-qoreid-sdk':{QoreIdSdk:{events:cb=>{callback=cb;return()=>{}},launch(){}}}},'android');
 const capture=prepareNativeKyc('qoreid');let settled=false;const promise=capture.launch({sdkSessionToken:'token'}).then(r=>{settled=true;return r});
 callback({event:'SESSION_RESULT'});t.mock.timers.tick(180000);await Promise.resolve();assert.equal(settled,false);
 capture.dispose();assert.equal(await promise,'cancelled');
 const failed=prepareNativeKyc('qoreid').launch({sdkSessionToken:'token'});const rejection=assert.rejects(failed,/timed out during preparation/);t.mock.timers.tick(90000);await rejection;
});
test('older binaries and web fail before a session can be created',()=>{
 assert.throws(()=>load().prepareNativeKyc('didit'),/latest TaskHub app build/);
 assert.throws(()=>load({},'web').prepareNativeKyc('qoreid'),/iOS and Android/);
});
test('iOS compatibility adapter is idempotent and preserves Expo lifecycle',()=>{
 const {patchQoreIdIos}=require('../plugins/with-native-kyc.js');
 const original=readFileSync('node_modules/@qore-id/react-native-qoreid-sdk/ios/RCTRNQoreIdSdk.swift','utf8');
 const patched=patchQoreIdIos(original);
 assert.equal(patchQoreIdIos(patched),patched);
 assert.match(patched,/RCTPresentedViewController\(\)/);assert.match(patched,/present\(navigation/);
 assert.match(patched,/self.captureNavigation = navigation/);
 assert.equal((patched.match(/self.captureNavigation\?\.dismiss/g)||[]).length,3);
 assert.doesNotMatch(patched,/as! UINavigationController|pushViewController|popViewController/);
 assert.throws(()=>patchQoreIdIos('unexpected native version'),/source changed/);
});

test('iOS QoreID pending completion returns capture to backend result checks',async()=>{
 let callback;
 const {prepareNativeKyc}=load({'@qore-id/react-native-qoreid-sdk':{QoreIdSdk:{events:cb=>{callback=cb;return()=>{}},launch(){}}}},'ios');
 const promise=prepareNativeKyc('qoreid').launch({sdkSessionToken:'token'});callback({event:'SESSION_RESULT'});assert.equal(await promise,'completed');
});

test('iOS visible capture outlives the preparation deadline',async t=>{
 t.mock.timers.enable({apis:['setTimeout']});let callback;
 const {prepareNativeKyc}=load({'@qore-id/react-native-qoreid-sdk':{QoreIdSdk:{events:cb=>{callback=cb;return()=>{}},launch(){}}}},'ios');
 const promise=prepareNativeKyc('qoreid').launch({sdkSessionToken:'token'});
 callback({event:'CAPTURE_READY'});t.mock.timers.tick(180000);
 callback({event:'SESSION_RESULT'});assert.equal(await promise,'completed');
});
