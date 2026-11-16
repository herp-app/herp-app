import type { RefObject } from "react";
import type { FormActionRef } from "../../../../../components/forms/FormAction";
import { useCallback, useRef, useState } from "react";
import { messageOf } from "../../shared/appErrors";

/**
 * @file The save logic the ports dialog and the sidecars dialog share. Both settings take effect
 * when the container is next created. So each dialog has a "Save", and a "Save & redeploy" that
 * also redeploys and closes the dialog.
 */

export type SaveMode = "save" | "saveRedeploy";

/**
 * The state and the handlers of such a dialog. The dialog gives `actionRef` and `submit` to its
 * form and calls `save` from its buttons. `save` makes the form submit, and the form calls
 * `submit` with its values.
 */
export default function useSaveOrRedeploy<V>({ write, onRedeploy, onClose, errorFallback }: {
    /** Sends the values to the server. It must be stable (useCallback). */
    write: (values: V) => Promise<void>;
    /** Creates the container anew. */
    onRedeploy: () => Promise<void>;
    onClose: () => void;
    /** The text for a failure that has no message of its own. */
    errorFallback: string;
}): {
    /** Why the last save failed. */
    error?: string;
    /** True after a "Save" went through, until the next save or the close. */
    saved: boolean;
    /** The button that was clicked, while its save is on its way. */
    busy?: SaveMode;
    actionRef: RefObject<FormActionRef>;
    submit: (values: V) => Promise<void>;
    save: (mode: SaveMode) => void;
    /** Forgets the messages and closes the dialog. */
    close: () => void;
} {
    const [error, setError] = useState<string>();
    const [saved, setSaved] = useState(false);
    const [busy, setBusy] = useState<SaveMode>();
    const actionRef = useRef<FormActionRef>(null);
    // The button that started the submit. It is a ref and no state, because the form calls
    // `submit` from `saved()` and would read the state as it was when the form last rendered.
    const mode = useRef<SaveMode>("save");

    const close = useCallback(() => {
        setError(undefined);
        setSaved(false);
        setBusy(undefined);
        onClose();
    }, [onClose]);

    const submit = useCallback(async (values: V) => {
        setError(undefined);
        setSaved(false);
        try {
            await write(values);
            if (mode.current === "saveRedeploy") {
                await onRedeploy();
                close();
                return;
            }
            setSaved(true);
        } catch (e) {
            setError(messageOf(e, errorFallback));
        }
    }, [write, onRedeploy, close, errorFallback]);

    const save = useCallback((next: SaveMode) => {
        mode.current = next;
        setBusy(next);
        actionRef.current?.saved(() => setBusy(undefined));
    }, []);

    return { error, saved, busy, actionRef, submit, save, close };
}
