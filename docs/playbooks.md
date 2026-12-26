# Fjell Sync playbook · TypeScript

1. Start from the Cup registration with local ID zero. Disconnect two clients
   at revision one. Accept a shirt change, deliver it twice and check a
   single revision increment. The second client must see a conflict.
2. Allow a position change in disjoint mode. Preserve shirt, player reference,
   parent keys and the hidden end date. Test a change away and back.
3. Revoke write access before replay. The receipt must not grant permission.
   Change the tenant or parent and expect rejection.
4. Simulate a disconnect after server commit. Resend the identical envelope.
   Check no extra write or duplicate notification. Resolve conflicts only by
   refreshing and sending a new deliberate edit.

## Verify in a clean checkout

```sh
npm ci && npm test && npm run example && npm pack --dry-run
```

Record the revision and versions used. Keep real customer records and connection
strings out of reports. When the expected behavior changes, add a small failing
fixture to [Conformance](https://github.com/fjellgrunn/conformance) and name the affected guarantee.

## Build 84 consumer

See the [scoped read playbook](../docs/failed-tests.md) for the independent `failedTests` and `frontier` functions. Only combine authenticated disjoint partitions. Run `node examples/cut.mjs < fixtures/build84.jsonl` after building. The fourth answer must retain count 2 and withdraw IDs until the final detail arrives.
