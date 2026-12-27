# A scoped, disjoint failure count

Version 0.2.0 adds a reader that counts failures from disjoint owner snapshots. The Build 84 fixture exercises the reader.
It exercises a local adapter for fjell-adaptive-v1/read-1. It does not redefine
the shared read contract. Keep each invocation inside one authorized view,
tenant, policy, ordered typed parent path, schema and principal. Reject partial
grants before calling. An input is an owner assertion, never a user claim.

```mermaid
flowchart LR
  L[Linux r2] --> F[Latest complete claims by owner]
  M[Mac r2] --> F
  W[Windows r1] --> F
  F --> C{All current and consistent?}
  C -->|no| U[Observed count only]
  C -->|yes| S[2 of 9 confirmed]
  S --> D{All IDs provided?}
  D -->|yes| I[Linux 1 and Mac 2]
  D -->|no| R[Refine missing detail]
```

Use Node 22.14+ or 24. Run `npm ci && npm test`, then:

```sh
node examples/cut.mjs < fixtures/build84.jsonl
```

Each line is one independent request. This CLI consumes bounded, trusted
fixture files. Do not expose stdin to unbounded network traffic.
`failedTests({messages, required, detail})` returns the observed sum of
undisputed owners, nullable confirmed count, nullable denominator, per-owner
revisions and gaps. Required revisions are lower bounds, not a global clock.
Each owner controls exactly three test slots numbered 0 through 2. Omitted
IDs mean summary only. Empty lists explicitly establish zero failures.
A dispute takes precedence over age. Current consistent counts can be final
while IDs are incomplete. A count-only request never returns IDs. Any missing,
stale or disputed owner prevents confirmation. This consumer does not fetch
history. An application must report unavailable historical cuts separately.

`frontier(messages)` keeps every contradictory latest claim, drops subsumed
summaries and discards superseded revisions. Forward this whole set after
checking grants. Never forward just the winning-looking detail. A later
complete owner snapshot supersedes a dispute. Inputs are limited to 256
snapshots per call. Fold larger sets through the frontier in bounded batches.
No tombstone, authorization, transport or durable storage is implicit here.
For overlapping partitions, authorize each source, deduplicate the complete record keys and join the authoritative records before counting. Adding each partition’s total would count some records twice.

## Migration and recovery

The existing checkout/edit wire format is unchanged. Keep 0.1.0 consumers on
their prior entry points. Install a checked source archive in isolation, run
the fixture and compare with the previous application before routing opt-in
reads. Abort on changed IDs, gap states, leaked scope data or stale replay.
Disable the optional consumer and restore the preceding pinned installation
to roll back. Retain per-owner high water marks. Never restore an older
authority state to roll back application code.
