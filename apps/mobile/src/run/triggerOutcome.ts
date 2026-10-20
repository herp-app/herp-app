import type { RunSource } from "./runStart";

/**
 * @file What a run start's `POST /workflows/<hid>/trigger` answered (plan §5 "Trigger response",
 * follow-ups §3), and its status-strip text. The server answers 403 for a caller without the
 * execute permission (checked before the payload), 400 for a scan payload its schema refuses, 404
 * for an unknown workflow or trigger key and 409 for a disabled workflow. A scanned code gets its
 * own wording (the code is what the user holds); a card keeps the server message for 400/404.
 * Pure module. The trigger POST is never retried.
 */

export type TriggerOutcome =
    | { kind: "started"; jobId: string }
    /** The trigger fired but the engine dropped the run (e.g. one already running). */
    | { kind: "dropped" }
    /** 403: no execute permission (any more); the cards reload. */
    | { kind: "notAllowed" }
    /** 400: the payload does not fit the trigger's schema. */
    | { kind: "invalid"; message: string }
    /** 404: the workflow or its trigger does not exist (here); the cards reload. */
    | { kind: "notFound"; message: string }
    /** 409: the workflow is disabled; the cards reload. */
    | { kind: "disabled" }
    /** Any other non-2xx: the server message. */
    | { kind: "failed"; message: string }
    /** Network error or timeout: the job may exist already, Open tasks refresh shortly. */
    | { kind: "unconfirmed" };

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === "object" && value !== null && !Array.isArray(value);
}

function nonEmpty(value: unknown): string | undefined {
    return typeof value === "string" && value.trim().length > 0 ? value.trim() : undefined;
}

/** Reads an answer the server gave. `body` is the parsed JSON body, undefined when there was none. */
export function parseTriggerResponse(status: number, body: unknown): TriggerOutcome {
    const fields = isRecord(body) ? body : {};
    if (status >= 200 && status < 300) {
        if (fields.dropped === true) return { kind: "dropped" };
        const jobId = nonEmpty(fields.jobId);
        if (jobId) return { kind: "started", jobId };
        return { kind: "failed", message: "The server did not start the workflow" };
    }
    if (status === 403) return { kind: "notAllowed" };
    if (status === 409) return { kind: "disabled" };
    const message = nonEmpty(fields.message) ?? nonEmpty(fields.error) ?? `Start failed (${status})`;
    if (status === 400) return { kind: "invalid", message };
    if (status === 404) return { kind: "notFound", message };
    return { kind: "failed", message };
}

/** Whether the cards may be out of date after this outcome (permission, workflow or trigger gone). */
export function triggerOutcomeStaleCards(outcome: TriggerOutcome): boolean {
    return outcome.kind === "notAllowed" || outcome.kind === "notFound" || outcome.kind === "disabled" || outcome.kind === "failed";
}

/** Text for the status strip; undefined for `started`. */
export function triggerOutcomeMessage(outcome: TriggerOutcome, source: RunSource = "mobile"): string | undefined {
    const scanned = source === "scan";
    switch (outcome.kind) {
        case "started":
            return undefined;
        case "dropped":
            return "Already running";
        case "notAllowed":
            return scanned ? "You may not use this code" : "Not allowed";
        case "invalid":
            return scanned ? "This code's content is not valid" : outcome.message;
        case "notFound":
            return scanned ? "This code doesn't belong to this server" : outcome.message;
        case "disabled":
            return "This workflow is switched off";
        case "failed":
            return outcome.message;
        case "unconfirmed":
            return "Could not confirm the start, check Open tasks";
    }
}
