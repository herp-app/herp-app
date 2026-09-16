import type { ReactNode } from "react";
import { Box, Card, CardContent, FormHelperText, Typography, styled } from "@mui/material";
import OutlinedFieldset from "../forms/fieldsLayer/OutlinedFieldset";
import T from "../translation/Translation";

/**
 * How an input widget is framed in a form: `card` — label, description and a card, the look of
 * the document widget; `fieldset` — the outlined fieldset composite inputs (reference, asset,
 * multiple …) use; `none` — label and description, no frame.
 */
export type FieldFrameMode = "card" | "fieldset" | "none";

interface Props {
    mode: FieldFrameMode;
    id?: string;
    /** Untranslated label; hidden when absent. */
    label?: string;
    /** Untranslated description, shown below the label. */
    description?: string;
    required?: boolean;
    error?: boolean;
    children: ReactNode;
}

const FrameCard = styled(Card)(() => ({
    mb: 4,
    backgroundColor: "inherit",
}));

/**
 * The frame around an input widget's body. The host draws it — for the document widget and for
 * every app-provided widget — so widgets of any origin sit in a form alike and the frame is a
 * matter of configuration (the widget type's `frame`, an instance's `frame` and `hideLabel`),
 * not of widget code.
 */
export default function FieldFrame(props: Props) {
    const { mode, id, label, description, required, error, children } = props;
    const heading = <>
        {label && <Typography><T>{label}</T></Typography>}
        {description && <FormHelperText sx={{ ml: 0 }} error={error}><T>{description}</T></FormHelperText>}
    </>;

    if (mode === "fieldset") {
        return (
            <OutlinedFieldset id={id} label={label ? <T>{label}</T> : undefined} required={required} error={error}>
                {description && <FormHelperText sx={{ ml: 0 }} error={error}><T>{description}</T></FormHelperText>}
                {children}
            </OutlinedFieldset>
        );
    }
    if (mode === "card") {
        return (
            <FrameCard className="documentWrapper" id={id}>
                <CardContent>
                    {heading}
                    {children}
                </CardContent>
            </FrameCard>
        );
    }
    return (
        <Box id={id}>
            {heading}
            {children}
        </Box>
    );
}
