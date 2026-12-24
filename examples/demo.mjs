import { readFileSync } from "node:fs";
import { domain } from "@fjell/schema";
import { start, checkout, edit, reconcile } from "../dist/index.js";
const load = (n) =>
  JSON.parse(
    readFileSync(new URL("../fixtures/" + n + ".json", import.meta.url)),
  );
const d = domain(load("cup")),
  { record, grant } = load("offline");
let state = start(d, grant.scope, record);
const copy = checkout(d, state, grant);
for (const request of [
  edit(copy, "device-1", { shirt: 11 }),
  edit(copy, "device-2", { shirt: 9 }),
  edit(copy, "device-1", { shirt: 11 }),
]) {
  const { next, outcome, replayed } = reconcile(
    d,
    state,
    request,
    grant,
    "2026-07-01T00:00:00.000Z",
  );
  console.log(JSON.stringify({ outcome, replayed }));
  state = next;
}
