/** Local consumer for the fixed, disjoint Build 84 view. Authenticate the
 * owner and select a single authorized scope before calling this reducer. */
export declare const shards: readonly ["linux", "mac", "win"];
export type Shard = (typeof shards)[number];
export type Cut = Record<Shard, number>;
type Snapshot = {
    view: "failed-tests/1";
    build: 84;
    shard: Shard;
    rev: number;
    total: 3;
    failed: number;
    ids?: number[];
};
type Gap = "missing" | "outdated" | "disputed" | "insufficient";
export interface Answer {
    observedCount: number;
    confirmedCount: number | null;
    total: 9 | null;
    ids: Record<Shard, number[]> | null;
    revisions: Partial<Cut>;
    gaps: Partial<Record<Shard, Gap>>;
}
export declare function readCut(raw: unknown): Cut;
export declare function snapshot(raw: unknown): Snapshot;
/** Retain every distinct maximal claim so forwarding cannot resolve disputes.
 * With three fixed tests each owner has at most eight maximal claims. */
export declare function frontier(messages: unknown): Snapshot[];
export declare function failedTests(request: unknown): Answer;
export {};
