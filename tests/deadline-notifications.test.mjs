import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';

test('push reminders open bids and refunds prefer the wallet over the related task', () => {
  const previous=process.env.EXPO_PUBLIC_ONESIGNAL_APP_ID;
  process.env.EXPO_PUBLIC_ONESIGNAL_APP_ID='test-app';
  try {
    const routes=[],module={exports:{}};let click;
    const code=ts.transpileModule(readFileSync(new URL('../lib/push.ts',import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020}}).outputText;
    const mocks={'expo-router':{router:{push:value=>routes.push(value)}},'@react-native-async-storage/async-storage':{__esModule:true,default:{getItem:async()=> 'shown'}},'react-native':{Platform:{OS:'ios'},AppState:{currentState:'active',addEventListener(){return {remove(){}}}}},'react-native-onesignal':{LogLevel:{Verbose:6,Error:2},OneSignal:{Debug:{setLogLevel(){}},initialize(){},User:{pushSubscription:{getIdAsync:async()=>null,addEventListener(){},removeEventListener(){}}},Notifications:{requestPermission:async()=>true,getPermissionAsync:async()=>true,addEventListener(type,listener){click=listener;},removeEventListener(){}}}}};
    new Function('require','module','exports',code)(name=>mocks[name],module,module.exports);
    module.exports.initPush();
    for(const data of [{type:'bid_selection_reminder',taskId:'task-1'},{action:'view_task_bids',taskId:'task-1'},{type:'bid_expired',taskId:'task-1',bidId:'bid-1'},{type:'escrow_refund',taskId:'task-1'},{action:'view_wallet',taskId:'task-1'}]) click({notification:{additionalData:data}});
    assert.deepEqual(routes,[{pathname:'/task-details',params:{id:'task-1',tab:'bids'}},{pathname:'/task-details',params:{id:'task-1',tab:'bids'}},{pathname:'/task-details',params:{id:'task-1'}},'/wallet','/wallet']);
  } finally {if(previous===undefined)delete process.env.EXPO_PUBLIC_ONESIGNAL_APP_ID;else process.env.EXPO_PUBLIC_ONESIGNAL_APP_ID=previous;}
});
