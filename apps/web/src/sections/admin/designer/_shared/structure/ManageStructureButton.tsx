import type { IField, ISchema } from 'herp-types';
import { Button, Text } from "herp-ui";
import { Box } from '@mui/material';
import AccountTreeIcon from '@mui/icons-material/AccountTree';
import { useContext, useState } from 'react';
import T from '../../../../../components/translation/Translation';
import FieldStructureModal from './FieldStructureModal';
import { FieldEditContext } from '../widget/WidgetChooser';
import btn from "../../../../../ui/buttons/buttonLayout.module.css";
import u from "../../../../../ui/layout/utils.module.css";

/**
 * Button + structure modal for managing a FieldDocument / FieldBlock's
 * `fields` schema. Rendered inline by `FieldEdit` (NOT via `componentByPath`
 * on the form) — the previous form-widget integration synced a stale `fields`
 * snapshot back through the parent's form atom, which kept overwriting the
 * store on every parent edit.
 *
 * Reads the parent field via `FieldEditContext`; the modal pushes directly
 * into the surrounding DesignerSave scope, so closing is just chrome.
 */
export default function ManageStructureButton() {
    const ctx = useContext(FieldEditContext);
    const [open, setOpen] = useState(false);

    if (!ctx) return null;
    const parentField = ctx.field as IField & { fields?: ISchema };
    const count = parentField.fields ? Object.keys(parentField.fields).length : 0;

    return (
        <>
            {/* No outer caption — the caller (FieldEdit) wraps this button
                in a `LayoutFieldsetRaw` with a "Structure" header. */}
            <Box sx={{ my: 1 }}>
                <Button
                    variant="outlined"
                    size="small"
                    startIcon={<AccountTreeIcon />}
                    onClick={() => setOpen(true)}
                    fullWidth className={btn.startAligned}
                >
                    <T>Manage structure</T>
                    <Text className={u.ml1} component="span" variant="caption" color="muted">
                        ({count})
                    </Text>
                </Button>
            </Box>
            {open && (
                <FieldStructureModal
                    open={open}
                    onClose={() => setOpen(false)}
                    parentField={parentField}
                    breadcrumb={[parentField.label || parentField.name || String(parentField._hid)]}
                />
            )}
        </>
    );
}
