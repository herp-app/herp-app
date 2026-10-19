/**
 * @file What a card tap's `POST /workflows/<hid>/trigger` answered (plan §5 "Trigger response").
 * Pure module. The trigger POST is never retried.
 */

export type TriggerOutcome =
    | { kind: "started"; jobId: string }
    /** The trigger fired but the engine dropped the run (e.g. one already running). */
    | { kind: "dropped" }
    /** 403: no execute permission (any more); the cards reload. */
    | { kind: "notAllowed" }
    /** Any other non-2xx (a disabled or missing workflow answers 500): the server message. */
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
    const message = nonEmpty(fields.message) ?? nonEmpty(fields.error) ?? `Start failed (${status})`;
    return { kind: "failed", message };
}

/** Text for the status strip; undefined for `started`. */
export function triggerOutcomeMessage(outcome: TriggerOutcome): string | undefined {
    switch (outcome.kind) {
        case "started":
            return undefined;
        case "dropped":
            return "Already running";
        case "notAllowed":
            return "Not allowed";
        case "failed":
            return outcome.message;
        case "unconfirmed":
            return "Could not confirm the start, check Open tasks";
    }
}
