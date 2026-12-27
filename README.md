# @fjell/sync · TypeScript

Reconciles changes submitted against a base revision. Checks the write grant and returns the recorded outcome for a repeated request.

[Source release 0.2.0](https://github.com/fjellgrunn/sync/tree/2f22fc32a3efea0cecf28b435beabc3c35fe979c) · [Tests](tests) · [Integration checks](docs/playbooks.md)

## Reconcile two edits

Two clients read the same revision. Accept a permitted change from one client and replay it with its original operation ID. The revision should advance once. Check the other client’s older revision before applying its patch.

**Public API** · `start`, `checkout`, `edit`, `reconcile`

## Install in an application

Use Node.js 22.14+ or 24 with npm. Install this source archive in your application and commit the lockfile.

```sh
npm install --save-exact @fjell/sync@https://codeload.github.com/fjellgrunn/sync/tar.gz/2f22fc32a3efea0cecf28b435beabc3c35fe979c
```

This command installs `0.2.0`. The [portable comparison](https://getfjell.com/sync.html?language=typescript) also covers the original [`0.1.0` release](https://github.com/fjellgrunn/sync/tree/df4181e4dbfc80c2eb192cc0e66774dade368020). Its examples use the earlier dependency set.

[API reference](https://getfjell.com/sync.html?language=typescript) · [Diagram](https://getfjell.com/diagrams.html?language=typescript#flow-sync) · [Dependencies](https://getfjell.com/architecture.html?language=typescript#part-sync)

**Source edition 0.2.0** · [Specification](https://github.com/fjellgrunn/specification) · [Conformance](https://github.com/fjellgrunn/conformance) · [Playbook](docs/playbooks.md) · [Agent guide](AGENTS.md) · [Rust](https://github.com/fjellgrunn/rust-sync) · [Python](https://github.com/fjellgrunn/python-sync)

## Count failures across independent partitions

See the [scoped read playbook](docs/failed-tests.md) for the independent `failedTests` and `frontier` functions. Only combine authenticated disjoint partitions. Run `node examples/cut.mjs < fixtures/build84.jsonl` after building. The fourth answer must retain count 2 and withdraw IDs until the final detail arrives.

## Run locally

Node 22.14+ or 24 with npm. Git is required for pinned source dependencies. Run at the repository root.

```sh
npm ci && npm test && npm run example && npm pack --dry-run
```

```ts
import {start, checkout, edit, reconcile} from "@fjell/sync";
const state = start(d, grant.scope, record);
const device = checkout(d, state, grant);
const request = edit(device, "device-1", {shirt: 11});
const {next, outcome} = reconcile(d, state, request, grant, now);
```
[Runnable example](examples/demo.mjs).

## One authority per scoped record

1. Call `start` once for a complete, validated Item with a stable scope.
   Never recreate that authority to service a retry.
2. The server constructs an authenticated grant binding `scope`, `actor`,
   the complete `key`, a declared `view` and the allowed `writable` subset.
   Send only the result of `checkout` to the device. A view must be safe
   for the actor to read, including its key.
3. Build `edit` with a unique operation ID, original revision and selected
   field changes. Keep the exact envelope durable and private while offline.
   Do not accept a grant, server clock, actor or full replacement from a client.
4. In a server transaction, read the latest private state, reauthorize,
   call `reconcile` and atomically store `next` with its receipts. Acknowledge
   only after commit. A duplicate operation with an identical payload returns
   the original outcome. Reuse with a different payload fails. A replayed
   outcome may be older than the current head. Refresh the view.
5. Invalidate dependent caches after commit using the returned changed view
   names. Check revisions even for views whose selected values did not change.
   Keep the authoritative record and all receipts on the server.

## Conflicts are explicit

Strict mode rejects any stale revision. Set `mode: "disjoint"` in a trusted
grant only when a field may merge independently. The authority tracks the
last change of every field. Even a change from 7 to 11 and back to 7 conflicts
with a disconnected edit based on the first 7. A change with any conflict
leaves the entire record intact. Retry a reviewed resolution with a fresh
checkout and new ID. For linked fields such as currency and an integer
amount, use strict mode or `guards: [["currency","amountMinor"]]`. Guards
detect concurrent changes to any field in the specified group. They do not
enforce application-specific invariants on a new value.

This preview handles scalar patches to one existing, live Item. The server
must process **all** updates through its revision protocol. It does not
allow reparenting, creation, deletion, reference changes or cross-record
transactions. Caller-provided timestamps use the profile's millisecond UTC
format. Bound operations and bytes. Each authority keeps up to 4096 receipts,
including no-ops and conflicts. At capacity new operations fail closed.
Keep the complete ordered journal. The server checks its operation IDs,
scope, edit fields, outcome shape and revision sequence before checkout or
replay. On `STATE` stop and investigate the stored history. Recover from a
verified backup. Do not reset the authority or drop a damaged receipt.
These consistency checks cannot authenticate an untrusted journal.

No automatic eviction, network delivery, background retry or device storage
is assumed. Design retention and migration before deploying a durable service.

[SQLite authority](https://github.com/fjellgrunn/python-sync/blob/main/src/fjell_sync/sqlite.py)
shows the transaction boundary, including a durable reply on reconnect.

The synthetic Cup and Ledger records are adapted from [example-team](https://github.com/fjellgrunn/example-team/tree/785acd728d555d5a5e91841f5bb22b3ba64e72cc/fixtures) under Apache-2.0.
