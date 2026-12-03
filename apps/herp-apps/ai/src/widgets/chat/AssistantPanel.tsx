import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useAtomValue, useStore } from "jotai";
import { useOpenRecord, useT } from "herp-widget";
import type { PalettePanelProps } from "herp-widget";
import { ChatAtomsContext } from "./chatContext.js";
import { createChatAtoms, type ILocalTurn } from "./chatState.js";
import Composer from "./Composer.js";
import type { IConversationStorage } from "./conversationStorage.js";
import { loadConversation } from "./conversationStorage.js";
import { createFetchApi } from "./fetchApi.js";
import MessageList from "./MessageList.js";
import { createPanelSession, panelPageAtom } from "./panelSession.js";
import { resumeLabel } from "./resumeLabel.js";
import { createTurnClient } from "./turnClient.js";
import { turnKeeperAtom } from "./turnKeeper.js";
import { ChatFrame, RecordLinks, StartOverButton, type IRecordLinks } from "./ui.js";

/**
 * @file The panel of "Ask the assistant" in the search palette. How the entry was chosen decides
 * what the typed question does (panelSession.ts): from a normal search it starts a new
 * conversation, by its command it follows up on the conversation this browser tab keeps, by the
 * row "Continue" it only opens it. A new choice while the panel is mounted (a new `openedAt`) is
 * handled the same way. The answer streams in with one line per tool and a Stop button; below it a
 * field takes a follow-up, with one round Send button at its end that turns into Stop while an
 * answer runs. A small "New question" button at the top right forgets the conversation and keeps
 * the panel open, empty, with the caret in the field. Below an answer there is no button, only
 * "Try again" on a failed one.
 * A record hid in an answer is a link: it opens the record in a new herp tab and closes the palette, so the
 * conversation waits for Cmd+K. The panel stays mounted while the palette is closed, so a running
 * answer goes on; when an answer ends while the palette is closed, the panel tells the host
 * (`notify`), which marks the palette's trigger. When the palette shows the panel again, the
 * follow-up field gets the focus. While the conversation has turns, the panel hands the host its
 * last question (`setResume`), so the empty palette offers "Continue: …"; "New question" removes it.
 * An empty question (`/ask` alone, or that row) opens the conversation and sends nothing. It talks
 * to the app only through the host's `appFetch`. The
 * questions still being sent and the turns this page load started are shared by every panel of
 * the page (`panelPageAtom`), so a start that comes back after its panel closed lands in the next.
 */

/** The tab's sessionStorage, or nothing where the browser blocks it. */
function tabStorage(): IConversationStorage | undefined {
    try {
        return window.sessionStorage;
    } catch {
        return undefined;
    }
}

/** A key for a local turn; unique enough within one tab. */
function newKey(): string {
    return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

export default function AssistantPanel({ question, via, openedAt, appFetch, notify, hide, setResume, visible }: PalettePanelProps) {
    const t = useT();
    const store = useStore();
    const keeper = useAtomValue(turnKeeperAtom);
    const page = useAtomValue(panelPageAtom);
    const openRecord = useOpenRecord();
    const inputRef = useRef<HTMLInputElement>(null);

    // The host's functions may change between renders; the session always calls the newest.
    const host = useRef({ appFetch, notify, setResume, visible });
    useEffect(() => {
        host.current = { appFetch, notify, setResume, visible };
    }, [appFetch, notify, setResume, visible]);

    const [{ atoms, session }] = useState(() => {
        const storage = tabStorage();
        const atoms = createChatAtoms(loadConversation(storage, page.waiting));
        const fetch = (path: string, init?: RequestInit) => host.current.appFetch(path, init);
        const client = createTurnClient(createFetchApi(fetch), { stream: fetch, storage });
        const session = createPanelSession({
            store,
            atoms,
            client,
            keeper,
            page,
            storage,
            newKey,
            onSettled: () => {
                if (!host.current.visible) host.current.notify();
            },
        });
        return { atoms, session };
    });

    // The request the panel was mounted with; a later choice of the entry (a new `openedAt`) is
    // a new request to the mounted panel.
    const handled = useRef(openedAt);
    useEffect(() => {
        session.attach(question, via);
        return () => session.detach();
        // Mount and unmount only: later requests come through the effect below.
    }, [session]);
    useEffect(() => {
        if (openedAt === handled.current) return;
        handled.current = openedAt;
        session.ask(question, via);
    }, [session, openedAt, question, via]);

    // The palette's row "Continue: <last question>" while the conversation has turns.
    const label = resumeLabel(useAtomValue(atoms.turns));
    useEffect(() => {
        host.current.setResume(label);
    }, [label]);

    // Shown again (or for the first time): the caret goes into the follow-up field. Once more after
    // the next frame, where the palette's dialog moves the focus when it opens.
    useEffect(() => {
        if (!visible) return undefined;
        const focus = () => inputRef.current?.focus({ preventScroll: true });
        focus();
        const frame = requestAnimationFrame(focus);
        return () => cancelAnimationFrame(frame);
    }, [visible]);

    const recordLinks = useMemo<IRecordLinks>(() => ({
        open: (hid) => {
            // A new herp tab, so the record does not cover the page the user asked from.
            openRecord(hid, { mode: "tab" });
            hide();
        },
        title: t("Open the record"),
    }), [openRecord, hide, t]);

    const send = useCallback((text: string) => { void session.send(text); }, [session]);
    const stop = useCallback(() => { void session.stop(); }, [session]);
    const retry = useCallback((turn: ILocalTurn) => session.retry(turn), [session]);
    // A new question: the conversation and its row "Continue" go, the panel stays open and the
    // caret waits in the field.
    const startOver = useCallback(() => {
        session.clear();
        host.current.setResume(null);
        inputRef.current?.focus({ preventScroll: true });
    }, [session]);

    return (
        <ChatAtomsContext.Provider value={atoms}>
            <RecordLinks.Provider value={recordLinks}>
                <ChatFrame>
                    <StartOverButton label={t("New question")} onClick={startOver} />
                    <MessageList canWrite onRetryTurn={retry} />
                    <Composer onSend={send} onStop={stop} inputRef={inputRef} />
                </ChatFrame>
            </RecordLinks.Provider>
        </ChatAtomsContext.Provider>
    );
}
