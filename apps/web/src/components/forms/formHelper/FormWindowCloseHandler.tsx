import { Button } from "@mui/material";
import { Dialog, DialogActions, DialogContent, DialogTitle } from "herp-ui";
import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState } from "react";
import T from "../../translation/Translation";
import { useFormDirtyCount, useFormPresence, useFormUser } from "../formContext/FormContext";
import { useTabWillNavigate } from "../../../app/tabs/TabContext";
import { getHid } from "../../../utils/helper";
import { isHumanUser } from "../../../utils/userTypes";

/**
 * @file Close guard of a form: while the form holds unsaved changes (dirty fields) and no other
 * person edits it with the user, leaving it — navigating the tab, closing it through the close ref,
 * or unloading the window — asks first. With another person present the changes stay in their
 * shared session, so nothing asks. Only an armed guard asks (a form in a collaboration session or
 * one whose host closes it through the ref); settings, designer and filter forms stay unguarded.
 */

export type FormCloseRef = {
    onClose: (close: () => void) => void
}

type Props = {
    /** The guard asks only when armed. */
    armed: boolean;
}

const FormWindowCloseHandler = forwardRef(({ armed }: Props, ref: React.Ref<FormCloseRef>) => {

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

    // Register willNavigate hook scoped to the current tab
    useTabWillNavigate((next) => {
        if (didChange) {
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
        if (didChange) {
            setOpen(true);
            nextFnc.current = close;
            return;
        }
        close();
    }, [didChange]);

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
