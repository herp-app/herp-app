import type { ChangeAddressOutcome, PairOutcome } from "../session/sessionClient";

/**
 * @file Pure texts of the settings page (follow-ups plan §6 "Settings"): what an address change or a
 * re-pairing with a new code ended in. The old session is kept in every case these describe.
 */

/** The message for an address change that did not happen; undefined for `changed`. */
export function changeAddressMessage(outcome: ChangeAddressOutcome): string | undefined {
    switch (outcome.kind) {
        case "changed":
            return undefined;
        case "invalid":
            return "Enter the server address, e.g. herp.example.com.";
        case "unchanged":
            return "This is the current address.";
        case "unreachable":
            return "No herp server answers at this address.";
        case "currentOffline":
            return "The current address cannot be reached to confirm your session. Connect with a new code instead.";
        case "notVerified":
            return outcome.reason === "otherUser"
                ? "This address belongs to another herp server or user. Connect with a new code instead."
                : outcome.reason === "unauthorized"
                    ? "This address does not accept your session. Connect with a new code instead."
                    : `The server at this address could not confirm your session${outcome.status !== undefined ? ` (${outcome.status})` : ""}.`;
        case "sessionEnded":
            return "The session ended meanwhile.";
        case "failed":
            return outcome.message;
    }
}

/** The message for a re-pairing that did not happen; undefined for `paired`. */
export function repairMessage(outcome: PairOutcome, serverName: string): string | undefined {
    switch (outcome.kind) {
        case "paired":
            return undefined;
        case "unreachable":
            return `Cannot reach ${serverName}. Is this phone on the right network?`;
        case "rejected":
            return "Code expired or already used. Create a new one.";
        case "offline":
            return "The connection was lost while pairing. Create a new code.";
        case "failed":
            return outcome.message;
    }
}
