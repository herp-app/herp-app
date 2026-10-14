import type { IDataInputScope, IField } from 'herp-types';
import { IconButton, Popover, Tooltip } from '@mui/material';
import { readOnly$, useCellValue } from '@mdxeditor/editor';
import DataObjectIcon from '@mui/icons-material/DataObject';
import { useRef, useState } from 'react';
import PillSelector from '../../../dataInputField/pillSelector/PillSelector';

/**
 * Toolbar button for the markdown editor that opens the standard
 * `PillSelector` popover. Inserts the picked pill via the existing
 * `INSERT_*_COMMAND` plugins — which work transparently inside MDXEditor
 * because the editor is itself a Lexical instance and the plugins
 * dispatch through `useLexicalComposerContext()`.
 *
 * Pass an `acceptData` so the pill picker's `isDataCompatible` gate
 * knows the target field shape. For a generic markdown body that
 * accepts any string, the host can synthesize a `Field__string` shape.
 * Like the editor's own toolbar buttons, it is disabled while the editor
 * is read-only.
 */
export interface HerpPillsToolbarButtonProps {
    acceptData: IField;
    /** Legacy regex gate for which context keys / pill types the picker offers.
     *  Ignored when an enclosing `ConfigContext` declares the contracts. */
    scope?: IDataInputScope;
}

export default function HerpPillsToolbarButton({ acceptData, scope }: HerpPillsToolbarButtonProps) {
    const anchorRef = useRef<HTMLButtonElement>(null);
    const [open, setOpen] = useState(false);
    const readOnly = useCellValue(readOnly$);

    return (
        <>
            <Tooltip title="Insert data pill">
                <span>
                    <IconButton
                        ref={anchorRef}
                        size="small"
                        disabled={readOnly}
                        onClick={() => setOpen(true)}
                        sx={{ p: 0.5 }}
                    >
                        <DataObjectIcon fontSize="small" />
                    </IconButton>
                </span>
            </Tooltip>
            <Popover
                open={open}
                onClose={() => setOpen(false)}
                anchorEl={anchorRef.current}
                anchorOrigin={{ vertical: 'bottom', horizontal: 'left' }}
                transformOrigin={{ vertical: 'top', horizontal: 'left' }}
                slotProps={{
                    // Bound to the viewport and lay out as a flex column so the
                    // PillSelector's tab bar stays fixed and the list scrolls
                    // internally — long lists stay reachable near the page bottom.
                    paper: { sx: { minWidth: 360, maxWidth: 480, maxHeight: 'min(60vh, 520px)', display: 'flex', flexDirection: 'column', overflow: 'hidden' } },
                }}
            >
                <PillSelector acceptData={acceptData} scope={scope} />
            </Popover>
        </>
    );
}
