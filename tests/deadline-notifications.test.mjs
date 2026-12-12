import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import ts from 'typescript';

test('legacy startup does not load or initialize the retired engagement SDK',()=>{
 const module={exports:{}};let loaded=0,registered=0;
 const code=ts.transpileModule(readFileSync('lib/push.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText;
 new Function('require','module','exports',code)(()=>{loaded++;throw Error('No new native modules in legacy OTA');},module,module.exports);
 module.exports.initPush();const stop=module.exports.watchPushSubscriptionId(()=>registered++);stop();
 assert.equal(loaded,0);assert.equal(registered,0);
});
