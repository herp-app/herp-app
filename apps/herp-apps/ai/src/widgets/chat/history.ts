import type { IHistoryMessage } from "../../chat/turnInput.js";
import { MAX_TURN_CHARACTERS, shortened } from "../../chat/turnInput.js";
import type { ILocalTurn } from "./chatState.js";

/**
 * @file The history a follow-up sends: the questions and answer texts of the turns that ended
 * (done or stopped), oldest first. Tool lines, the model's thinking and failed turns stay out; the
 * model calls a tool again when it needs its data. There is no fixed number of messages, only the
 * app's size limits from src/chat/turnInput.ts: each message counts as the app shortens it, and the
 * oldest messages drop out until the question and the rest fit. The history never starts with an
 * answer, because the app would drop it anyway. The plan says how many messages were left out, so
 * the panel can say so.
 */

export interface IHistoryPlan {
    /** The earlier messages to send, oldest first. */
    history: IHistoryMessage[];
    /** How many earlier messages were left out to stay within the size limit. */
    dropped: number;
}

/** The messages of the turns that ended: each question, and its answer when it has one. */
function messagesOf(turns: ILocalTurn[]): IHistoryMessage[] {
    const messages: IHistoryMessage[] = [];
    for (const turn of turns) {
        if (turn.status !== "done" && turn.status !== "stopped") continue;
        messages.push({ role: "user", text: shortened(turn.text) });
        if (turn.answer.trim() !== "") messages.push({ role: "assistant", text: shortened(turn.answer) });
    }
    return messages;
}

/** The history for a question after the given turns. */
export function historyFor(turns: ILocalTurn[], question: string): IHistoryPlan {
    const history = messagesOf(turns);
    let characters = question.length + history.reduce((sum, message) => sum + message.text.length, 0);
    let dropped = 0;
    while (history.length > 0 && (characters > MAX_TURN_CHARACTERS || history[0].role === "assistant")) {
        const [first] = history.splice(0, 1);
        characters -= first.text.length;
        dropped += 1;
    }
    return { history, dropped };
}
