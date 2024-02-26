import { isEqual } from "lodash";
import { forwardRef, useEffect, useImperativeHandle, useRef } from "react";
import { getUntrackedObject } from "react-tracked";
import { ILayout } from "../../../../components/layout/ILayout";
import { deepOmit } from "../../../../utils/helper";
import { useLayoutDesignerState } from "./LayoutDesignerContext";


export type LayoutDesignerActionSubmit = (values: ILayout) => void;
export type LayoutDesignerActionChange = (values: ILayout) => void;

type Props = {
    onSubmit?: LayoutDesignerActionSubmit;
    onChange?: LayoutDesignerActionChange;
    defaultMeta: Omit<ILayout, "rows" | "_hid">;
}

export type LayoutDesignerActionRef = {
    submit: (callback?: (success: boolean, data?: ILayout) => void) => void
}

const LayoutDesignerAction = forwardRef((props: Props, ref: React.Ref<LayoutDesignerActionRef>) => {
    const { onSubmit, onChange, defaultMeta } = props;
    const layoutState = useLayoutDesignerState();
    const layout = getUntrackedObject(layoutState.layout);
    const lastChangedValues = useRef<ILayout>();

    useEffect(() => {
        if (!layout) {
            return;
        }

        const dataChanged = !isEqual(layout, lastChangedValues.current);

        if (onChange && dataChanged) {
            lastChangedValues.current = layout;
            let layoutToSend = deepOmit(layout, ["_hid"], (key, value) => {
                return String(value).search("-") >= 0 ? true : false
            }) as ILayout;

            onChange(layoutToSend);
        } 
    }, [layout, onChange]);

    const submit = (callback?: (success: boolean, data?: ILayout) => void) => {
        if (!layout) {
            if (callback) callback(false);
            return;
        }

        // send unchanged system layouts back
        if (layout.bundle === "system" && !layoutState.changed) {
            if (callback && layout) callback(true, layout);
            if (onSubmit && layout) onSubmit(layout);
            return;
        }

        // change meta info when a system layout was changed to create a new layout
        let layoutToSend = deepOmit(layout, ["_hid"], (key, value) => {
            return String(value).search("-") >= 0 ? true : false
        }) as ILayout;
        if (layout.bundle === "system" && layoutState.changed) {
            layoutToSend = {
                ...layoutToSend,
                ...defaultMeta,
            };
            layoutToSend._hid = "";
        }

        if (callback && layout) callback(true, layoutToSend);
        if (onSubmit && layout) onSubmit(layoutToSend);
    }

    useImperativeHandle(ref, () => ({
        submit,
    }));

    return null;
});

export default LayoutDesignerAction;