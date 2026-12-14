import * as React from "react";
import { resolveAccentColor, type AccentColor } from "../../utils/accent";

/**
 * @file herp-ui FieldHighlight: rings the box of every kit field inside it (TextField, Select,
 * Autocomplete, DatePicker) in an accent colour of the palette, e.g. while another person works in that
 * field (presence, designer proposal idea A, agreed with Johannes 2026-11-26). It has no MUI
 * counterpart. The colour reaches the fields through context, so a form can set it around any input
 * widget without the widget knowing; a nested FieldHighlight without `color` clears it for its
 * fields. The field's own focus ring wins while it has focus. It renders no element of its own.
 */

export interface FieldHighlightProps {
    /** Accent key of the ring (`teal`), or another MUI colour name mapped onto one; none: no ring. */
    color?: AccentColor | string;
    /** The fields to ring. */
    children: React.ReactNode;
}

const FieldHighlightContext = React.createContext<AccentColor | undefined>(undefined);

export function FieldHighlight({ color, children }: FieldHighlightProps) {
    return (
        <FieldHighlightContext.Provider value={resolveAccentColor(color)}>
            {children}
        </FieldHighlightContext.Provider>
    );
}

FieldHighlight.displayName = "FieldHighlight";

/** The accent key the field frames inside a FieldHighlight carry as `data-highlight`. Internal. */
export function useFieldHighlight(): AccentColor | undefined {
    return React.useContext(FieldHighlightContext);
}
