import { Button, Dialog, DialogActions, DialogContent, DialogTitle } from "@mui/material";
import { forwardRef, useEffect, useImperativeHandle, useMemo, useRef, useState } from "react";
import { useMenuDispatch } from "../../menus/MenuContext";
import T from "../../translation/Translation";
import { useFormState } from "../formContext/FormContext";

export type FormCloseRef = {
    onClose: (close: () => void) => void
}

type Props = {

}

const FormWindowCloseHandler =  forwardRef((props: Props, ref: React.Ref<FormCloseRef>) => {

    const {renderedFields, presence} = useFormState();
    const dispatch = useMenuDispatch();
    const [open, setOpen] = useState(false);
    const nextFnc = useRef<() => void>();

    const didChange = useMemo(() => Object.entries(renderedFields).filter(([, field]) => field.changed === true).length > 0 && presence.length === 1, [renderedFields, presence]);

    useEffect(() => {
        if (!didChange) {
            return;
        }
        
        const onClose = (e: BeforeUnloadEvent) => {
            if (didChange) {
                e.stopPropagation();
                e.preventDefault();
                return e.returnValue = "Are you sure you want to exit?";
            } else {
    
            }
        };

        const onNavigate = (next: () => void) => {
            if (didChange) {
                setOpen(true);
                nextFnc.current = next;
                return;
            }
            next();
        };
        window.addEventListener("beforeunload", onClose);
        dispatch({type: "ADD_WILL_NAVIGATE_HOOK", hook: onNavigate});
        return () => {
            window.removeEventListener("beforeunload", onClose);
            dispatch({type: "REMOVE_WILL_NAVIGATE_HOOK", hook: onNavigate});
        }
    }, [dispatch, didChange]);

    const onClose = (close: () => void) => {
        if (didChange) {
            setOpen(true);
            nextFnc.current = close;
            return;
        }
        close();
    }

    useImperativeHandle(ref, () => ({
        onClose,
    }));

    return <>
        <Dialog open={open}>
            <DialogTitle><T>Unsaved changes</T></DialogTitle>
            <DialogContent>
                <T>Are you sure to exit this form?</T>
            </DialogContent>
            <DialogActions>
                <Button onClick={() => setOpen(false)}><T>No</T></Button>
                <Button onClick={() => {
                    if (nextFnc.current) {
                        nextFnc.current();
                    }
                }}><T>Yes</T></Button>
            </DialogActions>
        </Dialog>
    </>;
});

export default FormWindowCloseHandler;