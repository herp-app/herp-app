import { Fragment } from "react";
import { useAtomValue } from "jotai";
import { useT } from "herp-widget";
import { useChatAtoms } from "./chatContext.js";
import type { ILocalTurn } from "./chatState.js";
import { AssistantBubble, ErrorLine, Hint, MessageScroller, ThinkingLine, ToolLine, UserBubble, type ToolLineState } from "./ui.js";

/**
 * @file The messages of the palette panel's chat: the turns of the conversation, each the question
 * with the answer as it is written, a collapsed thinking line and one line per tool. A question that
 * left out the oldest messages says so in one line. A failed answer shows inline with a button to
 * try again; a failure with a known reason (no provider, three answers running, conversation or
 * question too long, connection lost) says it in its own words instead of the app's message. A
 * palette question that waits for the running answer shows in one line below the turns. A
 * question the app refused as invalid (400), or one that is too long, offers no other try.
 */

export interface IMessageListProps {
    /** False when nothing can be sent, so no failure offers another try. */
    canWrite: boolean;
    /** Tries a turn again. */
    onRetryTurn(turn: ILocalTurn): void;
}

const isActive = (turn: ILocalTurn): boolean => turn.status === "starting" || turn.status === "running" || turn.status === "stopping";

/** How a failure is shown: its text, whether it is a fault, and whether another try can help. */
interface IFailure {
    message: string;
    severity: "error" | "warning";
    retry: boolean;
}

export default function MessageList({ canWrite, onRetryTurn }: IMessageListProps) {
    const t = useT();
    const atoms = useChatAtoms();
    const turns = useAtomValue(atoms.turns);
    const queued = useAtomValue(atoms.queued);
    const busy = turns.some(isActive);

    const toolLabel = (state: ToolLineState): string => (
        state === "running" ? t("Running") : state === "done" ? t("Done") : state === "error" ? t("Failed") : t("Stopped")
    );
    const failureOf = (turn: ILocalTurn): IFailure => {
        switch (turn.reason) {
            case "provider":
                return { message: t("The assistant is not set up yet. An administrator switches it on for an AI provider."), severity: "warning", retry: true };
            case "limit":
                return { message: t("Three answers are already running. Wait until one is done, then try again."), severity: "warning", retry: true };
            case "size":
                return { message: t("The conversation is too long for the assistant. Start with a new question."), severity: "warning", retry: false };
            case "length":
                return { message: t("The question is too long for the assistant. Shorten it and send it again."), severity: "warning", retry: false };
            case "invalid":
                return { message: turn.error || t("The assistant could not answer."), severity: "error", retry: false };
            case "lost":
                return { message: t("The connection to the assistant was lost."), severity: "error", retry: true };
            default:
                return { message: turn.error || t("The assistant could not answer."), severity: "error", retry: true };
        }
    };
    // Grows with every change a reader at the bottom should follow.
    const stamp = `${turns.map((turn) => `${turn.status}${turn.answer.length}.${turn.reasoning.length}.${turn.tools.length}`).join("|")}|${queued ?? ""}`;

    return (
        <MessageScroller stamp={stamp}>
            {turns.length === 0 ? <Hint>{t("Ask the assistant a question.")}</Hint> : null}

            {turns.map((turn) => {
                const active = isActive(turn);
                const waiting = active && turn.answer === "";
                const failure = turn.status === "error" ? failureOf(turn) : undefined;
                return (
                    <Fragment key={turn.key}>
                        {turn.dropped ? <Hint>{t("The oldest messages were left out because the conversation is too long.")}</Hint> : null}
                        <UserBubble text={turn.text} />
                        {turn.tools.map((tool) => {
                            // A tool that never ended was cut off with its turn.
                            const state: ToolLineState = tool.state === "running" && !active ? "stopped" : tool.state;
                            return <ToolLine key={tool.callId} title={tool.title} state={state} stateLabel={toolLabel(state)} />;
                        })}
                        {waiting || (active && turn.reasoning) ? <ThinkingLine label={t("Thinking")} text={turn.reasoning} active={waiting} /> : null}
                        {turn.answer ? <AssistantBubble text={turn.answer} note={turn.status === "stopped" ? t("Stopped") : undefined} /> : null}
                        {!turn.answer && turn.status === "stopped" ? <Hint>{t("Stopped")}</Hint> : null}
                        {failure ? (
                            <ErrorLine
                                message={failure.message}
                                severity={failure.severity}
                                actionLabel={failure.retry && canWrite && !busy ? t("Try again") : undefined}
                                onAction={() => onRetryTurn(turn)}
                            />
                        ) : null}
                    </Fragment>
                );
            })}
            {queued ? <Hint>{t("Will be sent when the current answer is done: $question", { "$question": queued })}</Hint> : null}
        </MessageScroller>
    );
}
