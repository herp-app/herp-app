import type { FieldDesignMode, ISchema, IValues, LabelPlacement } from 'herp-types';
import type { FormActionRef } from '../../../../components/forms/FormAction';
import { Box, Typography } from '@mui/material';
import { useMemo, useRef } from 'react';
import Form from '../../../../components/forms/Form';
import T from '../../../../components/translation/Translation';
import useConfiguration from '../../../../utils/useConfiguration';
import LoadingConfiguration from '../../../../ui/loadingIndicators/LoadingConfiguration';
import { HeaderTitleSetting } from '../_shared/HeaderTitleSetting';
import { useConfigMenu } from '../_shared/useConfigMenu';
import { FormActionsList } from './FormActionsList';
import { VisibilityGroupsPanel } from '../layouts/VisibilityGroupsPanel';

/**
 * @file Right-sidebar panel that lets the user edit form-level metadata
 * (label / name / bundle / description, and the presentation defaults
 * `defaultFieldDesign` / `defaultLabelPlacement` for the form's fields)
 * when nothing else is selected.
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

const ALLOWED_FIELDS = [
    'label', 'name', 'bundle', 'description',
    'defaultFieldDesign', 'defaultLabelPlacement',
] as const;

/** The form metadata this sidebar edits (loaded values merged with pending edits). */
export interface FormMetadata {
    label?: string;
    name?: string;
    bundle?: string;
    description?: string;
    defaultFieldDesign?: FieldDesignMode;
    defaultLabelPlacement?: LabelPlacement;
}

export interface FormSettingsSidebarProps {
    /** Current merged form metadata (loaded + pending edits). */
    metadata: FormMetadata;
    /** Called with the full aggregated form values on every keystroke. */
    onMetadataChange: (next: IValues) => void;
    /** Form hid (used to locate the form's nav menu for created actions). */
    formHid: string;
    /** Bundle / entity hid for created action menus + delete targets. */
    bundle: string;
    entityHid?: string;
    /** Header-title override (herp-expression template). */
    headerTitle: string;
    onHeaderTitleChange: (next: string) => void;
    /** Custom header-action menu hids + their render layout tokens. */
    actions: string[];
    actionLayout: string[];
    onActionsChange: (next: string[]) => void;
    onActionLayoutChange: (next: string[]) => void;
}

export default function FormSettingsSidebar({
    metadata, onMetadataChange, formHid, bundle, entityHid,
    headerTitle, onHeaderTitleChange,
    actions, actionLayout, onActionsChange, onActionLayoutChange,
}: FormSettingsSidebarProps) {
    const { allMenus, parentMenuHid } = useConfigMenu(formHid);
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
            <HeaderTitleSetting
                value={headerTitle}
                onChange={onHeaderTitleChange}
                contextKey="formValues"
            />
            <FormActionsList
                bundle={bundle}
                entityHid={entityHid}
                actions={actions}
                actionLayout={actionLayout}
                onActionsChange={onActionsChange}
                onActionLayoutChange={onActionLayoutChange}
                parentMenuHid={parentMenuHid}
                allMenus={allMenus}
            />
            <VisibilityGroupsPanel />
        </Box>
    );
}
