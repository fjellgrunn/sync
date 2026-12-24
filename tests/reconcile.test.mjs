import { test } from "node:test";
import { strict as a } from "node:assert";
import { readFileSync } from "node:fs";
import { domain, Invalid } from "@fjell/schema";
import { start, checkout, edit, reconcile } from "../dist/index.js";
const load = (n) =>
  JSON.parse(
    readFileSync(new URL("../fixtures/" + n + ".json", import.meta.url)),
  );
const d = domain(load("cup")),
  { record, grant, steps } = load("offline"),
  at = "2026-07-01T00:00:00.000Z";
const s = start(d, grant.scope, record),
  copy = checkout(d, s, grant),
  req = edit(copy, "try-1", { shirt: 11 });
test("portable offline series includes replay, stale edits, opt-in merge, ABA and no-op", () => {
  let state = structuredClone(s);
  const seen = new Map();
  for (const op of steps) {
    seen.set(state.revision, checkout(d, state, grant));
    const intent = edit(seen.get(op.base), op.id, op.changes);
    const result = reconcile(
      d,
      JSON.parse(JSON.stringify(state)),
      intent,
      { ...grant, mode: op.mode ?? "strict" },
      at,
    );
    a.equal(result.replayed, op.replay ?? false);
    a.equal(result.outcome.status, op.status);
    a.equal(result.outcome.revision, op.revision);
    if (op.status === "applied")
      a.deepEqual(result.outcome.invalidated, ["roster"]);
    if (op.status === "conflict") a.ok(result.outcome.conflicts.length);
    state = result.next;
  }
  a.equal(state.record.shirt, 7);
  a.equal(state.record.position, "Wing");
  a.equal(state.receipts.length, 6);
  a.deepEqual(state.record.refs, record.refs);
  a.equal(state.record.events.updated.at, at);
  a.equal(s.revision, 1);
});
test("replay after later changes returns the original outcome without another write", () => {
  const first = reconcile(d, s, req, grant, at);
  const second = reconcile(
    d,
    first.next,
    edit(checkout(d, first.next, grant), "later", { shirt: 22 }),
    grant,
    at,
  );
  const again = reconcile(d, second.next, req, grant, at);
  a.deepEqual(again.outcome, first.outcome);
  a.deepEqual(again.next, second.next);
  a.equal(again.next.revision, 3);
  a.throws(
    () =>
      reconcile(d, first.next, { ...req, changes: { shirt: 12 } }, grant, at),
    { code: "REUSED" },
  );
  a.throws(
    () => reconcile(d, first.next, req, { ...grant, writable: [] }, at),
    { code: "SCOPE" },
  );
  const other = reconcile(d, first.next, req, { ...grant, actor: "else" }, at);
  a.equal(other.outcome.status, "conflict");
  a.equal(other.replayed, false);
});
test("untrusted envelope, unauthorized field, lifecycle and server clock", () => {
  a.deepEqual(Object.keys(copy.view.fields).sort(), ["position", "shirt"]);
  a.throws(() => edit(copy, "bad", { end: null }));
  for (const patch of [
    { scope: "else" },
    { changes: { start: "x" } },
    { key: { ...req.key, pk: 1 } },
    { view: "other" },
    { version: 2 },
    { actor: "x" },
    { revision: 8 },
    { changes: {} },
    { id: "" },
  ])
    a.throws(() => reconcile(d, s, { ...req, ...patch }, grant, at));
  a.throws(
    () => reconcile(d, s, { ...req, changes: { shirt: 100 } }, grant, at),
    Invalid,
  );
  a.throws(() => reconcile(d, s, req, grant, "2025-01-01T00:00:00.000Z"), {
    code: "CLOCK",
  });
  const deleted = structuredClone(s);
  deleted.record.events.deleted.at = at;
  a.throws(() => checkout(d, deleted, grant), { code: "DELETED" });
  a.throws(() => checkout(d, { ...s, changed: {} }, grant), { code: "STATE" });
  a.throws(
    () =>
      reconcile(
        d,
        { ...s, receipts: Array(4096).fill({ actor: "nobody" }) },
        req,
        grant,
        at,
      ),
    { code: "CAPACITY" },
  );
});
test("explicit guard couples balance and currency without exposing category", () => {
  const def = domain(load("ledger")),
    row = load("ledger-items")[2];
  const access = {
    actor: "owner",
    scope: "ledger/A",
    key: row.key,
    view: "summary",
    writable: ["amountMinor", "currency"],
    mode: "disjoint",
    guards: [["amountMinor", "currency"]],
  };
  const begin = start(def, access.scope, row),
    local = checkout(def, begin, access);
  const head = reconcile(
    def,
    begin,
    edit(local, "fix", { currency: "EUR" }),
    access,
    "2026-12-01T12:00:00.000Z",
  ).next;
  const conflict = reconcile(
    def,
    head,
    edit(local, "other", { amountMinor: 0 }),
    access,
    "2026-12-01T12:00:00.000Z",
  );
  a.deepEqual(conflict.outcome.conflicts, ["amountMinor"]);
  a.equal(conflict.next.record.category, "books");
  a.equal(conflict.next.record.amountMinor, -1250);
});

test("reject partial or inconsistent saved receipts before replaying a reply", () => {
  const accepted = reconcile(d, s, req, grant, at).next;
  for (const change of [
    (state) => state.receipts.splice(0),
    (state) => state.receipts.push(structuredClone(state.receipts[0])),
    (state) => {
      state.receipts[0].outcome.revision = 10;
    },
    (state) => {
      state.receipts[0].outcome.unrelated = "extra data";
    },
    (state) => {
      state.receipts[0].edit.key.pk = 1;
    },
    (state) => {
      state.receipts[0].outcome.conflicts = ["shirt"];
    },
    (state) => {
      state.receipts[0].outcome.invalidated = ["unknown"];
    },
    (state) => {
      state.receipts[0].edit.changes = { shirt: 100 };
    },
    (state) => {
      state.receipts[0].edit.changes = { shirt: 12 };
    },
    (state) => {
      state.changed.shirt = 1;
    },
    (state) => {
      state.receipts[0] = null;
    },
  ]) {
    const damaged = structuredClone(accepted);
    change(damaged);
    a.throws(() => reconcile(d, damaged, req, grant, at), { code: "STATE" });
    a.throws(() => checkout(d, damaged, grant), { code: "STATE" });
  }
  a.equal(reconcile(d, accepted, req, grant, at).replayed, true);
});
test("an actor's operation ID is independent of other actors", () => {
  const first = reconcile(d, s, req, grant, at).next;
  const other = { ...grant, actor: "coach-2" };
  const next = reconcile(d, first, req, other, at);
  a.equal(next.replayed, false);
  a.equal(next.outcome.status, "conflict");
  a.equal(reconcile(d, next.next, req, grant, at).outcome.status, "applied");
  a.equal(reconcile(d, next.next, req, other, at).outcome.status, "conflict");
});

test("a full valid journal permits only replay of an already recorded operation", () => {
  const seed = edit(copy, "seed", { shirt: record.shirt });
  const receipt = reconcile(d, s, seed, grant, at).next.receipts[0];
  const full = {
    ...s,
    receipts: Array.from({ length: 4096 }, (_, i) => ({
      ...receipt,
      edit: { ...seed, id: "id-" + i },
    })),
  };
  a.equal(
    reconcile(d, full, { ...seed, id: "id-4095" }, grant, at).replayed,
    true,
  );
  a.throws(() => reconcile(d, full, req, grant, at), { code: "CAPACITY" });
});
