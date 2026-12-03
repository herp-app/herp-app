import { useCallback, type Ref } from "react";
import { useAtomValue, useSetAtom } from "jotai";
import { useT } from "herp-widget";
import { useChatAtoms } from "./chatContext.js";
import { ComposerField } from "./ui.js";

/**
 * @file The composer of the palette panel's chat: the text being typed and the button that sends
 * it, which becomes a stop button while an answer is written. After the first question it asks for
 * a follow-up. The text lives in the chat's state, so the chat can put it back when a turn is gone.
 */

export interface IComposerProps {
    onSend(text: string): void;
    onStop(): void;
    /** The text field, for the panel to focus. */
    inputRef?: Ref<HTMLInputElement>;
}

export default function Composer({ onSend, onStop, inputRef }: IComposerProps) {
    const t = useT();
    const atoms = useChatAtoms();
    const draft = useAtomValue(atoms.draft);
    const busy = useAtomValue(atoms.busy);
    const turns = useAtomValue(atoms.turns);
    const dispatch = useSetAtom(atoms.dispatch);
    // Only a turn the app has named and that still runs can be stopped.
    const stoppable = turns.some((turn) => turn.status === "running" && turn.turnId !== undefined);

    const change = useCallback((text: string) => dispatch({ type: "draft", text }), [dispatch]);
    const send = useCallback(() => onSend(draft), [onSend, draft]);

    return (
        <ComposerField
            value={draft}
            onChange={change}
            onSend={send}
            onStop={onStop}
            busy={busy}
            stopDisabled={!stoppable}
            placeholder={turns.length === 0 ? t("Message the assistant") : t("Ask a follow-up")}
            sendLabel={t("Send")}
            stopLabel={t("Stop")}
            inputRef={inputRef}
        />
    );
}
