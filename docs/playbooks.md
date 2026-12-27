# Fjell Sync playbook · TypeScript

1. Start two clients from the same record at revision one. Submit one field change twice with the same operation ID. Require one revision increment. A competing edit based on the old revision should conflict.
2. In disjoint mode, change a second field. Keep the first change, reference keys, parent locations and hidden fields intact. Test an intervening change that was later reversed.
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
