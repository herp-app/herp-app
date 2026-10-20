import type { IFieldReference, IFieldsInputWidgetProps, IFieldWidget } from 'herp-types';
import { useCallback } from 'react';
import { FormHelperText } from '@mui/material';
import DisplayChooser from '../../displays/DisplayChooser';
import { useT } from '../../../../../components/translation/Translation';

/**
 * @file Workflow designer widget for a node config field that references a Display: an adapter
 * around the shared DisplayChooser (pick, create inline, edit the selected display). Wired only as
 * a config-form override (`componentByPath`) in WorkflowSidebarNodeEdit for the Show-information
 * node's `display`; not a generically registered input widget.
 */

/**
 * Display reference as the DisplayChooser: the field stores the chosen display's hid string
 * ('' when cleared). A populated display object as value is read through its hid. The picker
 * lists every display (the field is not scoped to an entity); an optional field offers "None".
 */
export default function WorkflowDisplayReferenceWidget(
    props: IFieldsInputWidgetProps<string, IFieldReference, IFieldWidget>,
) {
    const { value, onChange, field, error, errorShow } = props;
    const t = useT();

    const handleChange = useCallback((hid: string) => {
        onChange(hid);
    }, [onChange]);

    return <>
        <DisplayChooser
            value={value ?? undefined}
            onChange={handleChange}
            label={t(field.label ?? 'Display')}
            helperText={field.description ? t(field.description) : undefined}
            required={!field.optional}
        />
        {!!error && errorShow && <FormHelperText error>{error}</FormHelperText>}
    </>;
}
