/** A pure server-side transition. Persist next and its receipt in the same transaction. */
import { identity, key, item, patch, project, } from "@fjell/schema";
export class SyncError extends Error {
    code;
    constructor(code) {
        super(code);
        this.code = code;
        this.name = "SyncError";
    }
}
function check(ok, code) {
    if (!ok)
        throw new SyncError(code);
}
function object(x) {
    return !!x && typeof x === "object" && !Array.isArray(x);
}
function exact(x, keys) {
    return (object(x) &&
        Object.keys(x).length === keys.length &&
        keys.every((k) => Object.hasOwn(x, k)));
}
function token(x) {
    return typeof x === "string" && /^[A-Za-z0-9_.:/-]{1,128}$/.test(x);
}
function fields(x, allowed) {
    return (Array.isArray(x) &&
        Array.from(x).every((k) => allowed.includes(k)) &&
        new Set(x).size === x.length);
}
const base = ["format", "scope", "domain", "version", "revision"];
const valid = (x) => Number.isSafeInteger(x) && x > 0;
function context(s) {
    return {
        scope: s.scope,
        domain: s.domain,
        version: s.version,
        revision: s.revision,
    };
}
export function start(d, scope, raw) {
    check(token(scope), "SCOPE");
    const record = item(d, raw);
    return {
        format: "fjell.authority/1",
        domain: d.name,
        version: d.version,
        scope,
        record,
        revision: 1,
        changed: Object.fromEntries(Object.keys(d.items[record.key.kt].fields).map((k) => [k, 1])),
        receipts: [],
    };
}
function authorize(d, s, g) {
    check(exact(s, [...base, "record", "changed", "receipts"]) &&
        s.format === "fjell.authority/1" &&
        s.domain === d.name &&
        s.version === d.version &&
        valid(s.revision) &&
        Array.isArray(s.receipts) &&
        s.receipts.length <= 4096, "STATE");
    const row = item(d, s.record), kind = d.items[row.key.kt], all = Object.keys(kind.fields);
    check(exact(s.changed, all) &&
        Object.values(s.changed).every((v) => valid(v) && v <= s.revision), "STATE");
    check(object(g) &&
        token(g.actor) &&
        token(g.scope) &&
        g.scope === s.scope &&
        identity(key(d, g.key)) === identity(row.key) &&
        typeof g.view === "string" &&
        Object.hasOwn(kind.views, g.view) &&
        fields(g.writable, kind.views[g.view]) &&
        (!Object.hasOwn(g, "mode") ||
            g.mode === "strict" ||
            g.mode === "disjoint") &&
        (!Object.hasOwn(g, "guards") ||
            (Array.isArray(g.guards) && g.guards.every((v) => fields(v, all)))), "SCOPE");
    check(row.events.deleted.at === null, "DELETED");
    return kind;
}
/** Only this projection belongs on the client. Grants remain server-side. */
export function checkout(d, s, g) {
    authorize(d, s, g);
    return {
        format: "fjell.checkout/1",
        ...context(s),
        view: project(d, s.record, g.view),
    };
}
/** Build a disconnected patch. Authorization is checked again by reconcile. */
export function edit(copy, id, changes) {
    check(exact(copy, [...base, "view"]) &&
        copy.format === "fjell.checkout/1" &&
        copy.view?.format === "fjell.view/1" &&
        valid(copy.revision) &&
        token(id) &&
        object(changes) &&
        Object.keys(changes).length &&
        object(copy.view.fields) &&
        Object.keys(changes).every((f) => Object.hasOwn(copy.view.fields, f)), "EDIT");
    return structuredClone({
        format: "fjell.edit/1",
        ...context(copy),
        id,
        key: copy.view.key,
        view: copy.view.view,
        changes,
    });
}
function sameEdit(a, b) {
    return (a.scope === b.scope &&
        a.domain === b.domain &&
        a.version === b.version &&
        a.revision === b.revision &&
        a.view === b.view &&
        identity(a.key) === identity(b.key) &&
        exact(a.changes, Object.keys(b.changes)) &&
        Object.keys(b.changes).every((f) => a.changes[f] === b.changes[f]));
}
/** Re-read the latest state inside the server transaction, including on retry. */
export function reconcile(d, s, request, g, at) {
    const kind = authorize(d, s, g);
    check(exact(request, [...base, "id", "key", "view", "changes"]) &&
        request.format === "fjell.edit/1" &&
        token(request.id) &&
        valid(request.revision) &&
        request.revision <= s.revision &&
        object(request.changes), "EDIT");
    check(request.scope === s.scope &&
        request.domain === d.name &&
        request.version === d.version &&
        request.view === g.view &&
        identity(key(d, request.key)) === identity(s.record.key), "SCOPE");
    const fields = Object.keys(request.changes).sort();
    check(fields.length && fields.every((f) => g.writable.includes(f)), "SCOPE");
    const candidate = patch(d, s.record, request.changes, g.writable);
    const prior = s.receipts.find((r) => r.actor === g.actor && r.edit.id === request.id);
    if (prior) {
        check(sameEdit(prior.edit, request), "REUSED");
        return {
            next: structuredClone(s),
            outcome: structuredClone(prior.outcome),
            replayed: true,
        };
    }
    check(s.receipts.length < 4096, "CAPACITY");
    const conflicts = fields.filter((f) => {
        if (g.mode !== "disjoint")
            return request.revision !== s.revision;
        const guards = [
            f,
            ...(g.guards ?? []).filter((xs) => xs.includes(f)).flat(),
        ];
        return guards.some((k) => s.changed[k] > request.revision);
    });
    const changed = fields.filter((f) => s.record[f] !== candidate[f]);
    const next = structuredClone(s);
    const status = conflicts.length
        ? "conflict"
        : changed.length
            ? "applied"
            : "unchanged";
    const invalidated = [];
    if (status === "applied") {
        check(valid(s.revision + 1), "CAPACITY");
        check(typeof at === "string" && at >= s.record.events.updated.at, "CLOCK");
        candidate.events.updated.at = at;
        next.record = item(d, candidate);
        next.revision++;
        for (const f of changed)
            next.changed[f] = next.revision;
        for (const [v, cols] of Object.entries(kind.views))
            if (cols.some((f) => changed.includes(f)))
                invalidated.push(v);
    }
    const outcome = {
        status,
        revision: next.revision,
        conflicts,
        invalidated: invalidated.sort(),
    };
    next.receipts.push({
        actor: g.actor,
        edit: structuredClone(request),
        outcome: structuredClone(outcome),
    });
    return { next, outcome, replayed: false };
}
