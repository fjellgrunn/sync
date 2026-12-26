/** Local consumer for the fixed, disjoint Build 84 view. Authenticate the
 * owner and select a single authorized scope before calling this reducer. */
export const shards = Object.freeze(["linux", "mac", "win"]);
function check(ok) {
    if (!ok)
        throw new TypeError("invalid");
}
function fields(x, names) {
    check(x &&
        typeof x === "object" &&
        !Array.isArray(x) &&
        Object.keys(x).length === names.length &&
        names.every((n) => Object.hasOwn(x, n)));
}
function positive(n) {
    return Number.isSafeInteger(n) && Number(n) > 0;
}
export function readCut(raw) {
    fields(raw, shards);
    check(positive(raw.linux) && positive(raw.mac) && positive(raw.win));
    return { linux: raw.linux, mac: raw.mac, win: raw.win };
}
export function snapshot(raw) {
    check(raw != null);
    const detailed = Object.hasOwn(raw, "ids");
    fields(raw, [
        "view",
        "build",
        "shard",
        "rev",
        "failed",
        "total",
        ...(detailed ? ["ids"] : []),
    ]);
    const { view, build, shard, rev, failed, total, ids } = raw;
    check(view === "failed-tests/1" &&
        build === 84 &&
        total === 3 &&
        (shard === "linux" || shard === "mac" || shard === "win") &&
        positive(rev) &&
        typeof failed === "number" &&
        Number.isInteger(failed) &&
        !Object.is(failed, -0) &&
        failed >= 0 &&
        failed <= 3);
    const result = { view, build, shard, rev, total, failed };
    if (detailed) {
        check(Array.isArray(ids) &&
            ids.length === failed &&
            Array.from(ids).every((n, i) => Number.isInteger(n) &&
                !Object.is(n, -0) &&
                n >= 0 &&
                n < 3 &&
                (!i || n > ids[i - 1])));
        result.ids = [...ids];
    }
    return result;
}
/** Retain every distinct maximal claim so forwarding cannot resolve disputes.
 * With three fixed tests each owner has at most eight maximal claims. */
export function frontier(messages) {
    check(Array.isArray(messages) && messages.length <= 256);
    const rows = Array.from(messages, snapshot);
    return shards.flatMap((shard) => {
        const own = rows.filter((r) => r.shard === shard);
        const rev = Math.max(...own.map((r) => r.rev));
        const latest = own.filter((r) => r.rev === rev);
        const distinct = new Map();
        for (const r of latest) {
            if (!r.ids && latest.some((d) => d.ids && d.failed === r.failed))
                continue;
            distinct.set(JSON.stringify(r), r);
        }
        return [...distinct.keys()].sort().map((k) => distinct.get(k));
    });
}
export function failedTests(request) {
    fields(request, ["messages", "required", "detail"]);
    const { messages, detail } = request;
    check(typeof detail === "boolean");
    const required = readCut(request.required);
    const rows = frontier(messages);
    const revisions = {}, gaps = {};
    const ids = { linux: [], mac: [], win: [] };
    let observedCount = 0, confirmed = true;
    for (const shard of shards) {
        const claims = rows.filter((r) => r.shard === shard);
        const first = claims[0];
        if (!first) {
            gaps[shard] = "missing";
            confirmed = false;
            continue;
        }
        revisions[shard] = first.rev;
        if (claims.length > 1) {
            gaps[shard] = "disputed";
            confirmed = false;
            continue;
        }
        observedCount += first.failed;
        if (first.rev < required[shard]) {
            gaps[shard] = "outdated";
            confirmed = false;
        }
        else if (detail && !first.ids)
            gaps[shard] = "insufficient";
        else if (detail)
            ids[shard] = first.ids;
    }
    return {
        observedCount,
        confirmedCount: confirmed ? observedCount : null,
        total: confirmed ? 9 : null,
        ids: detail && !Object.keys(gaps).length ? ids : null,
        revisions,
        gaps,
    };
}
