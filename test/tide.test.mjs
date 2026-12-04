import assert from 'node:assert/strict';
import test from 'node:test';
import {nodes,pulses,switches,windows} from '../src/harbor.mjs';
import {destinationFor,initialSwitches,updateSwitches} from '../src/switches.mjs';
import {gatherArrivals} from '../src/arrivals.mjs';
import {receive} from '../src/receiving.mjs';
import {isFinished,replay,start,takeTurn} from '../engine.mjs';
import {historyKey,restore,save} from '../src/store.mjs';

const memory = () => {
  const data=new Map();
  return {getItem:key=>data.get(key) ?? null,setItem:(key,value)=>data.set(key,value)};
};
const waiting = {status:'waiting'};
const synced = [null,null,null,null,'M','J','M','M'];
const economical = [null,null,null,'L',null,'J',null,'M'];
const good = run => Object.values(run.markers).every(x=>x.status==='delivered');

test('the C connector has one exit and G remains a terminal',()=>{
  assert.deepEqual(nodes.C.next,['N']); assert.equal(nodes.G.next,undefined); assert.deepEqual(windows.G,[1,2]);
});
test('only branching nodes are actual switches',()=>{
  assert.deepEqual(switches,['J','K','L','M','N']);
});
test('all declared connections point to an existing harbor node',()=>{
  for(const node of Object.values(nodes)) for(const id of node.next ?? []) assert.ok(nodes[id]);
});
test('every pulse begins upstream and ends in a named gate',()=>{
  for(const pulse of Object.values(pulses)) {
    assert.ok(nodes[pulse.at].next); assert.ok(nodes[pulse.gate].terminal);
  }
});
test('S and G have different phase openings',()=>{
  assert.deepEqual(windows.S,[0,2]); assert.notDeepEqual(windows.S,windows.G);
});

test('a switch change takes effect now and persists into a wait',()=>{
  const toggled=updateSwitches(initialSwitches(),'J');
  assert.equal(destinationFor(nodes,toggled,'J'),'M');
  assert.equal(destinationFor(nodes,updateSwitches(toggled,null),'J'),'M');
});
test('a second flip returns a switch to its initial branch',()=>{
  assert.equal(updateSwitches(updateSwitches(initialSwitches(),'J'),'J').J,0);
});
test('a chosen flip leaves every other field unchanged',()=>{
  assert.deepEqual(updateSwitches(initialSwitches(),'L'),{J:0,K:0,L:1,M:0,N:0});
});
test('a non switching connector cannot accept a switch change',()=>{
  assert.throws(()=>updateSwitches(initialSwitches(),'C'),/Unknown switch/);
});
test('a sole outgoing edge can be read without a control flag',()=>{
  assert.equal(destinationFor(nodes,initialSwitches(),'C'),'N');
});

test('arrivals are grouped across routes before deciding a collision',()=>{
  const markers={ivory:{status:'active',node:'L'},ember:{status:'active',node:'K'},mint:waiting,coral:waiting};
  const data=gatherArrivals(nodes,pulses,markers,initialSwitches(),4);
  assert.deepEqual(data.incoming,{M:['ivory','ember'],A:['mint']});
});
test('a release appears at the original berth without moving twice',()=>{
  const {incoming}=gatherArrivals(nodes,pulses,{ivory:waiting,ember:waiting,mint:waiting,coral:waiting},initialSwitches(),1);
  assert.deepEqual(incoming,{A:['ivory'],B:['ember']});
});
test('already delivered markers are carried without moving again',()=>{
  const markers={ivory:{status:'delivered',node:'G'},ember:waiting,mint:waiting,coral:waiting};
  const {idle}=gatherArrivals(nodes,pulses,markers,initialSwitches(),2);
  assert.deepEqual(idle.ivory,markers.ivory);
});
test('an upstream pulse does not appear before release',()=>{
  const {idle}=gatherArrivals(nodes,pulses,{ivory:waiting,ember:waiting,mint:waiting,coral:waiting},initialSwitches(),1);
  assert.deepEqual(idle.mint,waiting);
});
test('arrival calculation keeps the source state untouched',()=>{
  const marker={status:'active',node:'J'};
  gatherArrivals(nodes,pulses,{ivory:marker,ember:waiting,mint:waiting,coral:waiting},initialSwitches(),3);
  assert.deepEqual(marker,{status:'active',node:'J'});
});

test('reaching the correct gate at a closed phase does not deliver',()=>{
  assert.equal(receive(windows,'G',1,pulses.ivory,6),'closed gate');
});
test('collision outranks intake by a gate that is actually open',()=>{
  assert.equal(receive(windows,'G',2,pulses.ivory,5),'collision');
});
test('a delivered pulse is accepted exactly at its deadline',()=>{
  assert.equal(receive(windows,'G',1,pulses.ivory,8),'delivered');
});
test('lateness is recorded even at an ordinary connector',()=>{
  assert.equal(receive(windows,'M',1,pulses.ivory,9),'late');
});
test('a live wrong terminal is distinct from a closed correct gate',()=>{
  assert.equal(receive(windows,'S',1,pulses.ivory,5),'wrong gate');
});

test('a failure on the default route stops after the simultaneous conflict',()=>{
  const state=replay(Array(7).fill(null)).at(-1);
  assert.equal(state.tick,7); assert.ok(isFinished(state)); assert.ok(!good(state));
  assert.equal(state.markers.mint.status,'collision'); assert.equal(state.markers.coral.status,'collision');
  assert.equal(takeTurn(state,null),state);
});
test('a valid four flip path brings both early packages in together',()=>{
  const frames=replay(synced);
  assert.equal(frames[4].markers.ivory.status,'active');
  assert.equal(frames[5].markers.ivory.status,'delivered');
  assert.equal(frames[5].markers.ember.status,'delivered');
  assert.ok(good(frames.at(-1)));
});
test('a three flip path delivers the same set with separate early arrivals',()=>{
  const frames=replay(economical);
  assert.equal(frames[4].markers.ivory.status,'delivered');
  assert.equal(frames[4].markers.ember.status,'active');
  assert.ok(good(frames.at(-1)));
});
test('the initial state retains actual zero beat',()=>{
  assert.equal(start().tick,0); assert.ok(!isFinished(start()));
});
test('an invalid live choice cannot mutate a ongoing harbor',()=>{
  const previous=takeTurn(start(),null);
  assert.throws(()=>takeTurn(previous,'Z'),/Unknown switch/);
  assert.equal(previous.tick,1);
});

test('storage rejects a missing switch rather than replaying half a run',()=>{
  const store=memory(); store.setItem(historyKey,'[null,"missing"]');
  assert.throws(()=>restore(store),/Invalid switch history/);
});
test('the normal saved list reopens the exact published finish',()=>{
  const store=memory(); save(store,synced);
  assert.deepEqual(replay(restore(store)).at(-1),replay(synced).at(-1));
});
test('a new session defaults to an empty history',()=>{
  assert.deepEqual(restore(memory()),[]);
});
test('a non array packet cannot restore as a schedule',()=>{
  const store=memory();store.setItem(historyKey,'{"tick":8}');
  assert.throws(()=>restore(store),/Invalid switch history/);
});
test('storage preserves a wait as literal null',()=>{
  const store=memory();save(store,[null,'L']);
  assert.deepEqual(restore(store),[null,'L']);
});
