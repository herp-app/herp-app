import type { ISchema, IValues } from 'herp-types';
import type { FormActionRef } from '../../../../components/forms/FormAction';
import { Box, Typography } from '@mui/material';
import { useMemo, useRef } from 'react';
import Form from '../../../../components/forms/Form';
import T from '../../../../components/translation/Translation';
import useConfiguration from '../../../../utils/useConfiguration';
import LoadingConfiguration from '../../../../ui/loadingIndicators/LoadingConfiguration';

/**
 * Right-sidebar panel that lets the user edit form-level metadata
 * (label / name / bundle / description) when nothing else is selected.
 *
 * Pattern mirrors `FieldEdit`: fetch the Form schema once, filter to the
 * allow-listed fields, mount a `<Form>` with the current metadata as
 * `values`, and route the per-keystroke `onChange` to the parent
 * (`FormDesignerInner`) so it can merge edits into the `form` prop fed
 * to `FormSync`. We DO NOT push a `form:update` from here directly —
 * `FormSync` owns the single push channel for the form hid; pushing
 * from two places would clobber each other (the later push wins
 * entirely).
 *
 * Keep the editor schema-driven so the bundle picker keeps its sticky
 * widget (BUNDLE_STICKY_INPUT_WIDGET) and the `name` field its
 * machine-name auto-slug — both already configured via Field.ts metas
 * on the Form schema.
 */

const ALLOWED_FIELDS = ['label', 'name', 'bundle', 'description'] as const;

export interface FormSettingsSidebarProps {
    /** Current merged form metadata (loaded + pending edits). */
    metadata: { label?: string; name?: string; bundle?: string; description?: string };
    /** Called with the full aggregated form values on every keystroke. */
    onMetadataChange: (next: IValues) => void;
}

export default function FormSettingsSidebar({ metadata, onMetadataChange }: FormSettingsSidebarProps) {
    const { data: schemaLoaded } = useConfiguration<{ schema: ISchema }>('/forms/schema');
    // Form mounts FormAction internally — passing any ref hides its
    // default Save button so the panel doesn't sprout a redundant
    // submit affordance (the designer's outer Save button covers it).
    const formActionRef = useRef<FormActionRef>(null);

    const schemaForForm = useMemo<ISchema | undefined>(() => {
        if (!schemaLoaded?.schema) return undefined;
        const allow = new Set<string>(ALLOWED_FIELDS);
        const out: ISchema = {};
        for (const [k, sub] of Object.entries(schemaLoaded.schema)) {
            if (allow.has(k)) out[k] = sub;
        }
        return out;
    }, [schemaLoaded]);

    if (!schemaForForm) return <LoadingConfiguration />;

    return (
        <Box>
            <Box sx={{ mb: 1 }}>
                <Typography variant="subtitle1"><T>Form Settings</T></Typography>
                <Typography variant="caption" color="text.secondary">
                    <T>Label, name and bundle of this form.</T>
                </Typography>
            </Box>
            <Form
                hid="formSettings"
                name="formSettings"
                schema={schemaForForm}
                values={metadata as IValues}
                onChange={onMetadataChange}
                actionRef={formActionRef}
            />
        </Box>
    );
}
