import type { IField, IFieldsInputWidgetProps, ISchema } from 'herp-types';
import { Box, Button, Typography } from '@mui/material';
import AccountTreeIcon from '@mui/icons-material/AccountTree';
import { useContext, useState } from 'react';
import T from '../../../../../components/translation/Translation';
import FieldStructureModal from './FieldStructureModal';
import { FieldEditContext } from '../widget/WidgetChooserButton';

/**
 * Form-widget override for the `fields` schema-path of a FieldDocument /
 * FieldBlock. Renders a chip-style button styled like the widget chooser;
 * click opens the structure modal seeded with the parent field from
 * `FieldEditContext`.
 *
 * Per DESIGNER_STRUCTURE.md the modal mounts its own `<DesignerSave>`, so
 * mutations stay scoped to the modal and only land in the surrounding
 * designer's change-set on Confirm (mergeChanges).
 */
export default function ManageStructureButton(_props: IFieldsInputWidgetProps<unknown>) {
    const ctx = useContext(FieldEditContext);
    const [open, setOpen] = useState(false);

    if (!ctx) return null;
    const parentField = ctx.field as IField & { fields?: ISchema };
    const count = parentField.fields ? Object.keys(parentField.fields).length : 0;

    return (
        <>
            <Box sx={{ my: 1 }}>
                <Typography variant="caption" sx={{ color: 'text.secondary', display: 'block', mb: 0.5 }}>
                    <T>Sub-fields</T>
                </Typography>
                <Button
                    variant="outlined"
                    size="small"
                    startIcon={<AccountTreeIcon />}
                    onClick={() => setOpen(true)}
                    sx={{ textTransform: 'none', justifyContent: 'flex-start', width: '100%' }}
                >
                    <T>Manage structure</T>
                    <Typography component="span" variant="caption" sx={{ ml: 1, color: 'text.secondary' }}>
                        ({count})
                    </Typography>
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
