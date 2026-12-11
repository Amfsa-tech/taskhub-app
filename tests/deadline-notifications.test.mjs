import test from 'node:test';
import assert from 'node:assert/strict';
import { pushFixture,flush,response } from './helpers/expo-push-fixture.mjs';
test('Expo notification taps open offers, chats, refunds, invitations and verification in the correct screen',async()=>{
 const f=pushFixture(),stop=f.api.initPush();f.api.setPushNavigationReady(true);await flush();
 const payloads=[{type:'bid_selection_reminder',taskId:'task-1'},{action:'view_task_bids',taskId:'task-1'},{type:'bid_expired',taskId:'task-1',bidId:'bid-1'},{type:'escrow_refund',taskId:'task-1'},{action:'view_wallet',taskId:'task-1'},{type:'chat',action:'open_conversation',conversationId:'conversation-1'},{type:'invitation',taskId:'task-2'},{type:'kyc'}];
 payloads.forEach((data,index)=>f.tap(response('event-'+index,data)));
 assert.deepEqual(f.routes,[{pathname:'/task-details',params:{id:'task-1',tab:'bids'}},{pathname:'/task-details',params:{id:'task-1',tab:'bids'}},{pathname:'/task-details',params:{id:'task-1'}},'/wallet','/wallet',{pathname:'/chat',params:{id:'conversation-1'}},{pathname:'/task-details',params:{id:'task-2'}},'/nin-verification']);stop();
});
