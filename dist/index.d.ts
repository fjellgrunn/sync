/** A pure server-side transition. Persist next and its receipt in the same transaction. */
import { type Domain, type Snapshot, type Key, type Projection, type Scalar } from "@fjell/schema";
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
    receipts: {
        actor: string;
        edit: Edit;
        outcome: Outcome;
    }[];
}
export declare class SyncError extends Error {
    readonly code: "STATE" | "SCOPE" | "EDIT" | "REUSED" | "CAPACITY" | "CLOCK" | "DELETED";
    constructor(code: "STATE" | "SCOPE" | "EDIT" | "REUSED" | "CAPACITY" | "CLOCK" | "DELETED");
}
export declare function start(d: Domain, scope: string, raw: unknown): State;
/** Only this projection belongs on the client. Grants remain server-side. */
export declare function checkout(d: Domain, s: State, g: Grant): Checkout;
/** Build a disconnected patch. Authorization is checked again by reconcile. */
export declare function edit(copy: Checkout, id: string, changes: Change): Edit;
/** Re-read the latest state inside the server transaction, including on retry. */
export declare function reconcile(d: Domain, s: State, request: Edit, g: Grant, at: string): {
    next: State;
    outcome: Outcome;
    replayed: boolean;
};
export * from "./cut.js";
