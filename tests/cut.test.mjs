import test from "node:test";
import assert from "node:assert/strict";
import * as sync from "../dist/index.js";
const linux = {view:"failed-tests/1",build:84,shard:"linux",rev:2,total:3,failed:1,ids:[1]};
const mac = {...linux,shard:"mac",ids:[2]};
const win = {...linux,shard:"win",rev:1,failed:0,ids:[]};
const rerun = {view:linux.view,build:84,shard:"linux",rev:3,total:3,failed:1};
const required = {linux:3,mac:2,win:1};
test("a newer summary retracts old IDs even after replay",()=>{
  const messages = [linux,mac,win,rerun,linux];
  // A summary patched onto a prior answer retains the stale ID.
  const result = sync.failedTests ? sync.failedTests({messages,required,detail:true})
    : {ids:Object.assign({},linux,rerun).ids};
  assert.equal(result.ids,null);
  assert.equal(result.confirmedCount,2);
  assert.deepEqual(result.gaps,{linux:"insufficient"});
});
