import type { FocusEvent, ReactNode } from "react";
import { FormControl, FormLabel, type SxProps, type Theme } from "@mui/material";

interface IOutlinedFieldsetProps {
    id?: string;
    /** Legend text/node; without it the frame is hidden by default (see showFrameWithoutLabel). */
    label?: ReactNode;
    required?: boolean;
    error?: boolean;
    /** Merged on top of the frame styles (spacing/width overrides). */
    sx?: SxProps<Theme>;
    /**
     * Dev-only escape hatch for widget code: render the frame even though no
     * label is set. Never expose this in any designer/UI configuration.
     */
    showFrameWithoutLabel?: boolean;
    onFocus?: (event: FocusEvent<HTMLElement>) => void;
    onBlur?: (event: FocusEvent<HTMLElement>) => void;
    children: ReactNode;
}

/**
 * Outlined frame for composite input widgets (asset, reference, multiple,
 * key/value, …) so they read like MUI's outlined TextField: a notched
 * fieldset border with the label sitting in the legend. MUI's FormControl
 * resets the native fieldset border, so without this the widgets only show
 * a free-standing label and the form gets hard to scan.
 */
export default function OutlinedFieldset(props: IOutlinedFieldsetProps) {
    const { id, label, required, error, sx, showFrameWithoutLabel, onFocus, onBlur, children } = props;

    const showFrame = Boolean(label) || showFrameWithoutLabel === true;

    const frameSx: SxProps<Theme> = (theme) => (showFrame ? {
        width: "100%",
        minWidth: 0,
        mt: 2,
        mb: 1,
        px: 1.5,
        pt: 0.5,
        pb: 1.5,
        border: "1px solid",
        borderRadius: 1,
        // Same tone as the outlined input's notched outline.
        borderColor: error
            ? theme.palette.error.main
            : theme.palette.mode === "light" ? "rgba(0, 0, 0, 0.23)" : "rgba(255, 255, 255, 0.23)",
        "&:hover": error ? undefined : { borderColor: theme.palette.text.primary },
    } : {
        width: "100%",
        minWidth: 0,
    });

    return <FormControl
        component="fieldset"
        id={id}
        error={error}
        onFocus={onFocus}
        onBlur={onBlur}
        sx={[frameSx, ...(Array.isArray(sx) ? sx : [sx])]}
    >
        {label ? <FormLabel
            component="legend"
            required={required}
            sx={{ px: 0.5, fontSize: "0.75rem", lineHeight: 1.4375 }}
        >
            {label}
        </FormLabel> : null}
        {children}
    </FormControl>;
}
