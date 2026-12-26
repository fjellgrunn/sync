/** A pure server-side transition. Persist next and its receipt in the same transaction. */
import {
  identity,
  key,
  item,
  patch,
  project,
  type Domain,
  type Snapshot,
  type Key,
  type Projection,
  type Scalar,
} from "@fjell/schema";
type Change = Record<string, Scalar>;
export interface Grant {
  scope: string;
  actor: string;
  key: Key;
  view: string;
  writable: string[];
  /** Strict is the default. Protect coupled fields when allowing disjoint changes. */
  mode?: "strict" | "disjoint";
  guards?: string[][];
}
interface Context {
  scope: string;
  domain: string;
  version: number;
  revision: number;
}
export interface Checkout extends Context {
  format: "fjell.checkout/1";
  view: Projection;
}
export interface Edit extends Context {
  format: "fjell.edit/1";
  key: Key;
  view: string;
  id: string;
  changes: Change;
}
export interface Outcome {
  status: "applied" | "unchanged" | "conflict";
  revision: number;
  conflicts: string[];
  invalidated: string[];
}
export interface State extends Context {
  format: "fjell.authority/1";
  record: Snapshot;
  changed: Record<string, number>;
  receipts: { actor: string; edit: Edit; outcome: Outcome }[];
}
export class SyncError extends Error {
  constructor(
    readonly code:
      "STATE" | "SCOPE" | "EDIT" | "REUSED" | "CAPACITY" | "CLOCK" | "DELETED",
  ) {
    super(code);
    this.name = "SyncError";
  }
}
function check(ok: unknown, code: SyncError["code"]): asserts ok {
  if (!ok) throw new SyncError(code);
}
function object(x: unknown): x is Record<string, unknown> {
  return !!x && typeof x === "object" && !Array.isArray(x);
}
function exact(x: unknown, keys: string[]) {
  return (
    object(x) &&
    Object.keys(x).length === keys.length &&
    keys.every((k) => Object.hasOwn(x, k))
  );
}
function token(x: unknown) {
  return typeof x === "string" && /^[A-Za-z0-9_.:/-]{1,128}$/.test(x);
}
function fields(x: unknown, allowed: string[]): x is string[] {
  return (
    Array.isArray(x) &&
    Array.from(x).every((k) => allowed.includes(k)) &&
    new Set(x).size === x.length
  );
}
const base = ["format", "scope", "domain", "version", "revision"];
const valid = (x: unknown): x is number =>
  Number.isSafeInteger(x) && (x as number) > 0;
function context(s: Context): Context {
  return {
    scope: s.scope,
    domain: s.domain,
    version: s.version,
    revision: s.revision,
  };
}
export function start(d: Domain, scope: string, raw: unknown): State {
  check(token(scope), "SCOPE");
  const record = item(d, raw);
  return {
    format: "fjell.authority/1",
    domain: d.name,
    version: d.version,
    scope,
    record,
    revision: 1,
    changed: Object.fromEntries(
      Object.keys(d.items[record.key.kt]!.fields).map((k) => [k, 1]),
    ),
    receipts: [],
  };
}
/** Check the private, append-only receipt journal before trusting a replay. */
function journal(d: Domain, s: State, views: Record<string, string[]>) {
  const seen = new Set<string>();
  let revision = 1;
  const confirmed = new Map<string, Scalar>(),
    witnessed = new Set<string>();
  for (const r of s.receipts) {
    check(exact(r, ["actor", "edit", "outcome"]) && token(r.actor), "STATE");
    const e = r.edit,
      o = r.outcome;
    check(
      exact(e, [...base, "id", "key", "view", "changes"]) &&
        e.format === "fjell.edit/1" &&
        token(e.id) &&
        valid(e.revision) &&
        e.revision <= revision &&
        e.domain === s.domain &&
        e.scope === s.scope &&
        e.version === s.version &&
        typeof e.view === "string" &&
        Object.hasOwn(views, e.view) &&
        object(e.changes),
      "STATE",
    );
    const op = JSON.stringify([r.actor, e.id]);
    check(!seen.has(op), "STATE");
    seen.add(op);
    try {
      check(identity(e.key) === identity(s.record.key), "STATE");
      patch(d, s.record, e.changes, views[e.view]!);
    } catch {
      throw new SyncError("STATE");
    }
    check(
      exact(o, ["status", "revision", "conflicts", "invalidated"]) &&
        fields(o.conflicts, Object.keys(e.changes)) &&
        fields(o.invalidated, Object.keys(views)),
      "STATE",
    );
    if (o.status === "applied") {
      check(!o.conflicts.length && o.invalidated.includes(e.view), "STATE");
      revision++;
    } else {
      check(
        !o.invalidated.length &&
          ((o.status === "conflict" &&
            o.conflicts.length > 0 &&
            e.revision < revision) ||
            (o.status === "unchanged" && !o.conflicts.length)),
        "STATE",
      );
    }
    if (o.status !== "conflict") {
      for (const [field, value] of Object.entries(e.changes)) {
        const marker = s.changed[field]!;
        if (o.status === "unchanged") {
          check(
            !confirmed.has(field) || confirmed.get(field) === value,
            "STATE",
          );
        } else {
          if (confirmed.has(field) && confirmed.get(field) !== value)
            check(marker >= revision, "STATE");
          if (marker === revision) witnessed.add(field);
        }
        confirmed.set(field, value);
      }
    }
    check(o.revision === revision, "STATE");
  }
  check(
    s.revision === revision &&
      (revision === 1 || Object.values(s.changed).includes(revision)),
    "STATE",
  );
  for (const [field, marker] of Object.entries(s.changed))
    check(marker === 1 || witnessed.has(field), "STATE");
  for (const [field, value] of confirmed)
    check(s.record[field] === value, "STATE");
}

function authorize(d: Domain, s: State, g: Grant) {
  check(
    exact(s, [...base, "record", "changed", "receipts"]) &&
      s.format === "fjell.authority/1" &&
      s.domain === d.name &&
      s.version === d.version &&
      valid(s.revision) &&
      Array.isArray(s.receipts) &&
      s.receipts.length <= 4096,
    "STATE",
  );
  const row = item(d, s.record),
    kind = d.items[row.key.kt]!,
    all = Object.keys(kind.fields);
  check(
    exact(s.changed, all) &&
      Object.values(s.changed).every((v) => valid(v) && v <= s.revision),
    "STATE",
  );
  check(
    object(g) &&
      token(g.actor) &&
      token(g.scope) &&
      g.scope === s.scope &&
      identity(key(d, g.key)) === identity(row.key) &&
      typeof g.view === "string" &&
      Object.hasOwn(kind.views, g.view) &&
      fields(g.writable, kind.views[g.view]!) &&
      (!Object.hasOwn(g, "mode") ||
        g.mode === "strict" ||
        g.mode === "disjoint") &&
      (!Object.hasOwn(g, "guards") ||
        (Array.isArray(g.guards) && g.guards.every((v) => fields(v, all)))),
    "SCOPE",
  );
  check(row.events.deleted.at === null, "DELETED");
  return kind;
}
/** Only this projection belongs on the client. Grants remain server-side. */
export function checkout(d: Domain, s: State, g: Grant): Checkout {
  const kind = authorize(d, s, g);
  journal(d, s, kind.views);
  return {
    format: "fjell.checkout/1",
    ...context(s),
    view: project(d, s.record, g.view),
  };
}
/** Build a disconnected patch. Authorization is checked again by reconcile. */
export function edit(copy: Checkout, id: string, changes: Change): Edit {
  check(
    exact(copy, [...base, "view"]) &&
      copy.format === "fjell.checkout/1" &&
      copy.view?.format === "fjell.view/1" &&
      valid(copy.revision) &&
      token(id) &&
      object(changes) &&
      Object.keys(changes).length &&
      object(copy.view.fields) &&
      Object.keys(changes).every((f) => Object.hasOwn(copy.view.fields, f)),
    "EDIT",
  );
  return structuredClone({
    format: "fjell.edit/1",
    ...context(copy),
    id,
    key: copy.view.key,
    view: copy.view.view,
    changes,
  });
}
function sameEdit(a: Edit, b: Edit) {
  return (
    a.scope === b.scope &&
    a.domain === b.domain &&
    a.version === b.version &&
    a.revision === b.revision &&
    a.view === b.view &&
    identity(a.key) === identity(b.key) &&
    exact(a.changes, Object.keys(b.changes)) &&
    Object.keys(b.changes).every((f) => a.changes[f] === b.changes[f])
  );
}
/** Re-read the latest state inside the server transaction, including on retry. */
export function reconcile(
  d: Domain,
  s: State,
  request: Edit,
  g: Grant,
  at: string,
) {
  const kind = authorize(d, s, g);
  check(
    exact(request, [...base, "id", "key", "view", "changes"]) &&
      request.format === "fjell.edit/1" &&
      token(request.id) &&
      valid(request.revision) &&
      request.revision <= s.revision &&
      object(request.changes),
    "EDIT",
  );
  check(
    request.scope === s.scope &&
      request.domain === d.name &&
      request.version === d.version &&
      request.view === g.view &&
      identity(key(d, request.key)) === identity(s.record.key),
    "SCOPE",
  );
  const fields = Object.keys(request.changes).sort();
  check(fields.length && fields.every((f) => g.writable.includes(f)), "SCOPE");
  const candidate = patch(d, s.record, request.changes, g.writable);
  const prior = s.receipts.find(
    (r) => r?.actor === g.actor && r.edit?.id === request.id,
  );
  check(prior || s.receipts.length < 4096, "CAPACITY");
  journal(d, s, kind.views);
  if (prior) {
    check(sameEdit(prior.edit, request), "REUSED");
    return {
      next: structuredClone(s),
      outcome: structuredClone(prior.outcome),
      replayed: true,
    };
  }
  const conflicts = fields.filter((f) => {
    if (g.mode !== "disjoint") return request.revision !== s.revision;
    const guards = [
      f,
      ...(g.guards ?? []).filter((xs) => xs.includes(f)).flat(),
    ];
    return guards.some((k) => s.changed[k]! > request.revision);
  });
  const changed = fields.filter((f) => s.record[f] !== candidate[f]);
  const next = structuredClone(s);
  const status = conflicts.length
    ? "conflict"
    : changed.length
      ? "applied"
      : "unchanged";
  const invalidated: string[] = [];
  if (status === "applied") {
    check(valid(s.revision + 1), "CAPACITY");
    check(typeof at === "string" && at >= s.record.events.updated.at, "CLOCK");
    candidate.events.updated.at = at;
    next.record = item(d, candidate);
    next.revision++;
    for (const f of changed) next.changed[f] = next.revision;
    for (const [v, cols] of Object.entries(kind.views))
      if (cols.some((f) => changed.includes(f))) invalidated.push(v);
  }
  const outcome: Outcome = {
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
export * from "./cut.js";
