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
import { ActionsList } from '../views/viewSidebar/ActionsList';
import { VisibilityGroupsPanel } from '../layouts/VisibilityGroupsPanel';

/**
 * @file Display-level metadata editor — mirrors `FormSettingsSidebar`. Edits
 * are routed up to `DisplayDesignerInner` and merged into the `display`
 * prop fed to `DisplaySync`, which owns the single `display:update`
 * push channel for this hid. Besides label/name/bundle/description it edits
 * the display's presentation defaults (`defaultFieldDesign`,
 * `defaultLabelPlacement`) and the opt-in `hideEmptyFields`.
 */

const ALLOWED_FIELDS = [
    'label', 'name', 'bundle', 'description',
    'defaultFieldDesign', 'defaultLabelPlacement', 'hideEmptyFields',
] as const;

/** The display metadata this sidebar edits (loaded values merged with pending edits). */
export interface DisplayMetadata {
    label?: string;
    name?: string;
    bundle?: string;
    description?: string;
    defaultFieldDesign?: FieldDesignMode;
    defaultLabelPlacement?: LabelPlacement;
    hideEmptyFields?: boolean;
}

export interface DisplaySettingsSidebarProps {
    metadata: DisplayMetadata;
    onMetadataChange: (next: IValues) => void;
    /** Display hid (used to locate the display's nav menu for created actions). */
    displayHid: string;
    bundle: string;
    entityHid?: string;
    headerTitle: string;
    onHeaderTitleChange: (next: string) => void;
    actions: string[];
    onActionsChange: (next: string[]) => void;
}

export default function DisplaySettingsSidebar({
    metadata, onMetadataChange, displayHid, bundle, entityHid,
    headerTitle, onHeaderTitleChange, actions, onActionsChange,
}: DisplaySettingsSidebarProps) {
    const { data: schemaLoaded } = useConfiguration<{ schema: ISchema }>('/displays/schema');
    const formActionRef = useRef<FormActionRef>(null);
    const { allMenus, parentMenuHid } = useConfigMenu(displayHid);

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
                <Typography variant="subtitle1"><T>Display Settings</T></Typography>
                <Typography variant="caption" color="text.secondary">
                    <T>Label, name and bundle of this display.</T>
                </Typography>
            </Box>
            <Form
                hid="displaySettings"
                name="displaySettings"
                schema={schemaForForm}
                values={metadata as IValues}
                onChange={onMetadataChange}
                actionRef={formActionRef}
            />
            <HeaderTitleSetting
                value={headerTitle}
                onChange={onHeaderTitleChange}
                contextKey="contentValues"
            />
            <Box sx={{ mt: 2 }}>
                <ActionsList
                    bundle={bundle}
                    entityHid={entityHid}
                    actions={actions}
                    onActionsChange={onActionsChange}
                    parentMenuHid={parentMenuHid}
                    allMenus={allMenus}
                    title="Header actions"
                    subtitle="Buttons shown in the display's section header."
                    suggestedActionKind="edit"
                />
            </Box>
            <VisibilityGroupsPanel />
        </Box>
    );
}
