import type { ReactNode } from "react";
import { Text } from "herp-ui";
import { Card, CardContent, FormHelperText } from "@mui/material";
import OutlinedFieldset from "../forms/fieldsLayer/OutlinedFieldset";
import T from "../translation/Translation";
import styles from "./FieldFrame.module.css";

/**
 * @file The frame the host draws around an input widget: a card (the document look) or a fieldset
 * with the label above and no visible frame (the group composite inputs use).
 */

/**
 * How an input widget is framed in a form: `card` — label, description and a card, the look of
 * the document widget; `fieldset` — the group composite inputs (reference, asset, multiple …) use:
 * the label above, no visible frame. A card keeps the space above that composite groups have
 * (FieldFrame.module.css).
 */
export type FieldFrameMode = "card" | "fieldset";

interface Props {
    mode: FieldFrameMode;
    /** For a fieldset: `field` (default) labels it like an input, `group` gives it a heading (see `OutlinedFieldset`). */
    variant?: "field" | "group";
    id?: string;
    /** Untranslated label; hidden when absent. */
    label?: string;
    /** Untranslated description, shown below the label. */
    description?: string;
    required?: boolean;
    error?: boolean;
    children: ReactNode;
}

/**
 * The frame around an input widget's body. The host draws it — for the document widget and for
 * every app-provided widget — so widgets of any origin sit in a form alike and the frame is a
 * matter of configuration (the widget type's `frame`, an instance's `frame` and `hideLabel`),
 * not of widget code. Any mode but `card` (also a `none` stored before) gets the fieldset.
 */
export default function FieldFrame(props: Props) {
    const { mode, variant, id, label, description, required, error, children } = props;

    if (mode === "card") {
        return (
            <Card className={`documentWrapper ${styles.card}`} id={id}>
                <CardContent>
                    {label && <Text><T>{label}</T></Text>}
                    {description && <FormHelperText sx={{ ml: 0 }} error={error}><T>{description}</T></FormHelperText>}
                    {children}
                </CardContent>
            </Card>
        );
    }
    return (
        <OutlinedFieldset id={id} variant={variant} label={label ? <T>{label}</T> : undefined} required={required} error={error}>
            {description && <FormHelperText sx={{ ml: 0 }} error={error}><T>{description}</T></FormHelperText>}
            {children}
        </OutlinedFieldset>
    );
}
