import type { ReactElement, ReactNode } from 'react';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useTabWillNavigate } from '../tabs/TabContext';
import SaveChangesDialog, { type SaveChangesAnswer } from './SaveChangesDialog';
import { saveOrder, type UnsavedRecord } from './unsavedModel';

/**
 * @file One "Save changes?" question per tab (designer, 2026-12-04). The forms of the tab with
 * unsaved changes (the page's form and the forms open in its record column) register here
 * (`useRegisterUnsaved`). Leaving the tab — closing it, opening another page in it — asks once for
 * all of them; closing levels of the record column asks for the forms in those levels (`ask` with a
 * filter). The answer: Cancel (stay), Don't save (leave; the listed forms are released, so their own
 * close does not ask again) or Save (the ticked forms one after the other, the column's top level
 * first and the page last; leave only when every save worked, else stay where the failing form shows
 * its errors). Outside a tab there is no provider and each form keeps its own question.
 */

/** A registered form: what the question lists, and how to save it (resolves whether it worked). */
export interface UnsavedEntry extends UnsavedRecord {
    save: () => Promise<boolean>;
}

/** What asking came to: nothing to ask, stay, leave without saving, or leave after saving. */
export type UnsavedOutcome = 'none' | 'cancel' | 'discard' | 'saved';

interface UnsavedChanges {
    register: (entry: UnsavedEntry) => void;
    unregister: (id: string) => void;
    /** Ask for the registered forms `filter` keeps (all without one). */
    ask: (filter?: (record: UnsavedRecord) => boolean) => Promise<UnsavedOutcome>;
    /** Whether the form was just answered for (Don't save), so its own close must not ask again. */
    isReleased: (id: string) => boolean;
}

const UnsavedChangesContext = createContext<UnsavedChanges | null>(null);

/** The tab's question; `null` outside a tab (the form keeps its own question). */
export function useUnsavedChanges(): UnsavedChanges | null {
    return useContext(UnsavedChangesContext);
}

/** Registers a form with unsaved changes while `entry` is given; `null` = nothing unsaved. */
export function useRegisterUnsaved(entry: UnsavedEntry | null): void {
    const unsaved = useUnsavedChanges();
    const id = entry?.id;
    const latest = useRef(entry);
    latest.current = entry;
    const { title, detail, depth, dockEntryId, inline } = entry ?? {};
    useEffect(() => {
        if (!unsaved || !id || !latest.current) return undefined;
        // The save function changes every render; the entry calls the latest one.
        unsaved.register({ ...latest.current, save: () => latest.current?.save() ?? Promise.resolve(true) });
        return () => unsaved.unregister(id);
    }, [unsaved, id, title, detail, depth, dockEntryId, inline]);
}

/** Waits a frame, so a saved record set in a field (the new customer in the order) reaches its form. */
function nextFrame(): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, 0));
}

/** The tab's question: one per tab (inside its `TabIdProvider`). */
export function UnsavedChangesProvider({ children }: { children: ReactNode }): ReactElement {
    const entries = useRef(new Map<string, UnsavedEntry>());
    const released = useRef(new Set<string>());
    const [question, setQuestion] = useState<{ records: UnsavedEntry[]; answer: (answer: SaveChangesAnswer) => void } | null>(null);
    const busy = useRef(false);

    const register = useCallback((entry: UnsavedEntry) => { entries.current.set(entry.id, entry); }, []);
    const unregister = useCallback((id: string) => {
        entries.current.delete(id);
        released.current.delete(id);
    }, []);
    const isReleased = useCallback((id: string) => released.current.has(id), []);

    const ask = useCallback(async (filter?: (record: UnsavedRecord) => boolean): Promise<UnsavedOutcome> => {
        const records = [...entries.current.values()].filter((entry) => !filter || filter(entry));
        if (records.length === 0) return 'none';
        if (busy.current) return 'cancel';
        busy.current = true;
        try {
            const answer = await new Promise<SaveChangesAnswer>((resolve) => setQuestion({ records, answer: resolve }));
            setQuestion(null);
            if (answer.kind === 'cancel') return 'cancel';
            const keep = answer.kind === 'save' ? saveOrder(records.filter((record) => answer.keep.includes(record.id))) : [];
            for (const record of keep) {
                if (!await record.save()) return 'cancel';
                await nextFrame();
            }
            // Everything not saved is let go: its own close must not ask again. Only for this answer.
            for (const record of records) released.current.add(record.id);
            setTimeout(() => { for (const record of records) released.current.delete(record.id); }, 0);
            return answer.kind === 'save' ? 'saved' : 'discard';
        } finally {
            busy.current = false;
        }
    }, []);

    // Leaving the tab (closing it, another page in it) asks for everything.
    useTabWillNavigate((next) => {
        void ask().then((outcome) => {
            if (outcome !== 'cancel') next();
        });
    });

    const value = useMemo<UnsavedChanges>(() => ({ register, unregister, ask, isReleased }), [register, unregister, ask, isReleased]);
    return (
        <UnsavedChangesContext.Provider value={value}>
            {children}
            {question && <SaveChangesDialog records={question.records} onAnswer={question.answer} />}
        </UnsavedChangesContext.Provider>
    );
}
