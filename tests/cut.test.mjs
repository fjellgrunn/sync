import test from "node:test";
import assert from "node:assert/strict";
import * as sync from "../dist/index.js";
const linux = {
  view: "failed-tests/1",
  build: 84,
  shard: "linux",
  rev: 2,
  total: 3,
  failed: 1,
  ids: [1],
};
const mac = { ...linux, shard: "mac", ids: [2] };
const win = { ...linux, shard: "win", rev: 1, failed: 0, ids: [] };
const rerun = {
  view: linux.view,
  build: 84,
  shard: "linux",
  rev: 3,
  total: 3,
  failed: 1,
};
const required = { linux: 3, mac: 2, win: 1 };
test("a newer summary retracts old IDs even after replay", () => {
  const messages = [linux, mac, win, rerun, linux];
  const result = sync.failedTests({ messages, required, detail: true });
  assert.equal(result.ids, null);
  assert.equal(result.confirmedCount, 2);
  assert.deepEqual(result.gaps, { linux: "insufficient" });
});
const summary = ({ ids, ...rest }) => rest;
const initial = [
  { ...linux, rev: 1, ids: [0] },
  { ...mac, rev: 1, failed: 2, ids: [0, 2] },
];
const cut = { linux: 2, mac: 2, win: 1 };
const ask = (messages, detail = true) =>
  sync.failedTests({ messages, detail, required: cut });
const current = [linux, mac, win];
test("missing, stale, count-only and known empty are distinct", () => {
  assert.deepEqual(ask([initial[0], summary(initial[1])]), {
    observedCount: 3,
    confirmedCount: null,
    total: null,
    ids: null,
    revisions: { linux: 1, mac: 1 },
    gaps: { linux: "outdated", mac: "outdated", win: "missing" },
  });
  assert.deepEqual(ask(current.map(summary)), {
    observedCount: 2,
    confirmedCount: 2,
    total: 9,
    ids: null,
    revisions: cut,
    gaps: { linux: "insufficient", mac: "insufficient", win: "insufficient" },
  });
  assert.deepEqual(ask(current, false), {
    observedCount: 2,
    confirmedCount: 2,
    total: 9,
    ids: null,
    revisions: cut,
    gaps: {},
  });
  assert.deepEqual(
    ask([...current, rerun, { ...rerun, ids: [0] }, linux]).ids,
    { linux: [0], mac: [2], win: [] },
  );
});
test("1,024 two-way partitions converge through forwarding, reordering and retry", () => {
  const all = [...initial, ...current].flatMap((x) => [summary(x), x]);
  const expected = {
    observedCount: 2,
    confirmedCount: 2,
    total: 9,
    ids: { linux: [1], mac: [2], win: [] },
    revisions: cut,
    gaps: {},
  };
  for (let mask = 0; mask < 1024; mask++) {
    const a = sync.frontier(all.filter((_, i) => mask & (1 << i)));
    const b = sync.frontier(all.filter((_, i) => !(mask & (1 << i))).reverse());
    assert.deepEqual(ask([...a, ...b, ...a]), expected);
    assert.deepEqual(ask([...b, ...a, ...b]), expected);
  }
});
test("contradictions survive forwarding until an owner supersedes them", () => {
  for (const claim of [
    { ...linux, ids: [2] },
    { ...summary(linux), failed: 0 },
  ]) {
    const first = sync.frontier([...current, claim]);
    const second = sync.frontier([summary(linux), ...first, linux]);
    assert.deepEqual(second, first);
    assert.deepEqual(ask(second, false), {
      observedCount: 1,
      confirmedCount: null,
      total: null,
      ids: null,
      revisions: cut,
      gaps: { linux: "disputed" },
    });
    assert.deepEqual(ask([rerun, ...second]).gaps, { linux: "insufficient" });
  }
});
test("closed, bounded, typed inputs and no aliasing", () => {
  const req = { messages: current, required: cut, detail: true };
  for (const bad of [
    null,
    {},
    [],
    { ...req, extra: 1 },
    { ...req, detail: 0 },
    { ...req, required: { ...cut, win: 0 } },
    { ...req, messages: Array(257).fill(win) },
    ...[
      null,
      { ...linux, build: "84" },
      { ...linux, shard: "os" },
      { ...linux, view: "other" },
      { ...linux, failed: 2, ids: [1, 0] },
      { ...linux, failed: 2, ids: [0, 0] },
      { ...linux, ids: ["0"] },
      { ...linux, ids: null },
      { ...linux, ids: [3] },
      { ...linux, ids: [-1] },
      { ...linux, ids: [] },
      { ...linux, ids: Array(1) },
      { ...linux, rev: Number.MAX_SAFE_INTEGER + 1 },
      { ...linux, rev: 0 },
      { ...linux, total: 2 },
      { ...linux, path: "hidden" },
      { ...linux, failed: true },
    ].map((x) => ({ ...req, messages: [x] })),
  ])
    assert.throws(() => sync.failedTests(bad), /invalid/);
  ask(current).ids.linux.pop();
  assert.deepEqual(linux.ids, [1]);
});
test("JavaScript consumers cannot change membership or erase an owner", () => {
  assert.throws(() => sync.shards.pop(), TypeError);
  assert.deepEqual(sync.frontier([win]), [win]);
});
test("negative zero cannot alias a test or count", () => {
  assert.throws(() => sync.snapshot({ ...win, failed: -0 }), TypeError);
  assert.throws(() => sync.snapshot({ ...linux, ids: [-0] }), TypeError);
});
