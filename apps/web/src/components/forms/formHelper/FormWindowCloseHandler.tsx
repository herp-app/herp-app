import type { FormActionRef } from "../FormAction";
import { Button, Dialog, DialogActions, DialogContent, DialogTitle } from "herp-ui";
import { forwardRef, useCallback, useEffect, useId, useImperativeHandle, useRef, useState } from "react";
import T, { useT } from "../../translation/Translation";
import { useFormDirtyCount, useFormInitialValues, useFormPresence, useFormUser } from "../formContext/FormContext";
import { useTabById, useTabId, useTabWillNavigate } from "../../../app/tabs/TabContext";
import { useDockEntry } from "../../../app/modal/dockEntryContext";
import { useInlineRecord } from "../../../app/modal/inlineRecordContext";
import { useRegisterUnsaved, useUnsavedChanges } from "../../../app/unsaved/UnsavedChanges";
import { getHid, isHidOrTempId } from "../../../utils/helper";
import { isHumanUser } from "../../../utils/userTypes";

/**
 * @file Close guard of a form: while the form holds unsaved changes (dirty fields) and no other
 * person edits it with the user, leaving it — navigating the tab, closing it through the close ref,
 * or unloading the window — asks first. With another person present the changes stay in their
 * shared session, so nothing asks. Only an armed guard asks (a form in a collaboration session or
 * one whose host closes it through the ref); settings, designer and filter forms stay unguarded.
 *
 * Inside a tab the form does not ask by itself: it registers with the tab's "Save changes?" question
 * (`UnsavedChangesProvider`, designer 2026-12-04), named after the tab (the page's form) or after its
 * record column window ("New customer"), with a way to save it (the form's action ref). Leaving the
 * tab asks there for all its forms at once; closing it through the ref asks there for this form. A
 * form the question let go (Don't save) closes without asking again. Outside a tab (the phone app, a
 * centred window over no tab) it keeps its own Yes / No question.
 */

/** How long a save from the question may take before it counts as failed (ms). */
const SAVE_TIMEOUT = 15000;

export type FormCloseRef = {
    onClose: (close: () => void) => void
}

type Props = {
    /** The guard asks only when armed. */
    armed: boolean;
    /** The form's action ref, through which the tab's question saves it. */
    actionRef?: React.RefObject<FormActionRef>;
}

const FormWindowCloseHandler = forwardRef(({ armed, actionRef }: Props, ref: React.Ref<FormCloseRef>) => {
    const t = useT();
    const id = useId();
    const unsaved = useUnsavedChanges();
    const dockEntry = useDockEntry();
    const inlineRecord = useInlineRecord();
    const tab = useTabById(useTabId());
    const initialValues = useFormInitialValues();

    const dirtyCount = useFormDirtyCount();
    const presence = useFormPresence();
    const me = useFormUser();
    const [open, setOpen] = useState(false);
    const nextFnc = useRef<() => void>();

    // Another human in the session keeps the changes alive; the user's own other connections
    // and machine users do not. No session (empty presence) is the user alone.
    const myHid = getHid(me);
    const othersPresent = presence.some((p) => getHid(p.user) !== myHid && isHumanUser(p.user));
    const didChange = armed && dirtyCount > 0 && !othersPresent;

    // In a tab: the tab's question lists this form while it has unsaved changes.
    const isNew = !isHidOrTempId(getHid(initialValues?._hid));
    const counted = { $count: dirtyCount };
    // A form below a field is named by its record; a column window by its label; the page by its tab.
    const recordLabel = inlineRecord?.label ?? dockEntry?.label;
    const title = recordLabel
        ? (isNew ? t("New $title", { $title: recordLabel }) : recordLabel)
        : (tab?.label ?? t("This page"));
    const inColumn = !!dockEntry && !inlineRecord;
    const detail = isNew
        ? (inColumn ? t("Not created yet, in the column") : t("Not created yet"))
        : (inColumn ? t("$count changes, in the column", counted) : t("$count changes", counted));
    useRegisterUnsaved(didChange ? {
        id,
        title,
        detail,
        depth: dockEntry ? dockEntry.depth : null,
        dockEntryId: dockEntry?.id,
        inline: !!inlineRecord,
        save: () => new Promise<boolean>((resolve) => {
            const action = actionRef?.current;
            if (!action) {
                resolve(false);
                return;
            }
            const timer = setTimeout(() => resolve(false), SAVE_TIMEOUT);
            action.saved((success) => {
                clearTimeout(timer);
                resolve(success);
            });
        }),
    } : null);

    // Register willNavigate hook scoped to the current tab (inside a tab the tab's question asks)
    useTabWillNavigate((next) => {
        if (didChange && !unsaved) {
            setOpen(true);
            nextFnc.current = next;
            return;
        }
        next();
    });

    useEffect(() => {
        if (!didChange) return;

        const onClose = (e: BeforeUnloadEvent) => {
            e.stopPropagation();
            e.preventDefault();
            return e.returnValue = "Are you sure you want to exit?";
        };
        window.addEventListener("beforeunload", onClose);
        return () => window.removeEventListener("beforeunload", onClose);
    }, [didChange]);

    const onClose = useCallback((close: () => void) => {
        if (!didChange || unsaved?.isReleased(id)) {
            close();
            return;
        }
        if (unsaved) {
            // Saved: the save hands the record over and closes its window itself.
            void unsaved.ask((record) => record.id === id).then((outcome) => {
                if (outcome === "discard" || outcome === "none") close();
            });
            return;
        }
        setOpen(true);
        nextFnc.current = close;
    }, [didChange, unsaved, id]);

    useImperativeHandle(ref, () => ({
        onClose,
    }), [onClose]);

    const onStay = useCallback(() => {
        setOpen(false);
        nextFnc.current = undefined;
    }, []);

    const onLeave = useCallback(() => {
        setOpen(false);
        const next = nextFnc.current;
        nextFnc.current = undefined;
        next?.();
    }, []);

    return <>
        <Dialog role="alertdialog" open={open}>
            <DialogTitle><T>Unsaved changes</T></DialogTitle>
            <DialogContent>
                <T>Are you sure to exit this form?</T>
            </DialogContent>
            <DialogActions>
                <Button onClick={onStay}><T>No</T></Button>
                <Button onClick={onLeave}><T>Yes</T></Button>
            </DialogActions>
        </Dialog>
    </>;
});

export default FormWindowCloseHandler;
