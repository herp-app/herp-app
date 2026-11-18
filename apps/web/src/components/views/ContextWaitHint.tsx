import { Alert } from "herp-ui";
import T from "../translation/Translation";

/**
 * @file Inline hint of a list that sends no request because a context value of its filter has no
 * value here — the view's stalled wait and the reference picker's blocked list show the same text.
 * Neutral on purpose: often nothing is wrong (a form field not filled in yet). A herp-ui info Alert.
 */

type Props = {
    /** What the filter waits for, e.g. `currentUser:/currentUser`. */
    waitingFor?: string[];
    /** An `error:` pill's message — the author's own hint, shown instead. */
    error?: string;
};

/** Info alert in place of the list: why nothing is loaded. Not a notification — it sits where the
 *  entries would be and goes away as soon as the filter resolves. */
export default function ContextWaitHint({ waitingFor, error }: Props) {
    if (error) {
        return <Alert severity="info"><T>{error}</T></Alert>;
    }
    if (waitingFor && waitingFor.length > 0) {
        return <Alert severity="info">
            <T replace={{ "$values": waitingFor.join(", ") }}>The filter of this list uses $values, which has no value here.</T>
        </Alert>;
    }
    return <Alert severity="info"><T>The filter of this list could not be resolved here.</T></Alert>;
}
