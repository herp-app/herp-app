import type { ISchema, IValues, LabelPlacement } from 'herp-types';
import { Text } from "herp-ui";
import type { FormActionRef } from '../../../../components/forms/FormAction';
import { useMemo, useRef } from 'react';
import Form from '../../../../components/forms/Form';
import T from '../../../../components/translation/Translation';
import useConfiguration from '../../../../utils/useConfiguration';
import LoadingConfiguration from '../../../../ui/loadingIndicators/LoadingConfiguration';
import { HeaderTitleSetting } from '../_shared/HeaderTitleSetting';
import { useConfigMenu } from '../_shared/useConfigMenu';
import { ActionsList } from '../views/viewSidebar/ActionsList';
import { VisibilityGroupsPanel } from '../layouts/VisibilityGroupsPanel';
import panel from '../_shared/panel/DesignerPanel.module.css';

/**
 * @file Display-level metadata editor — mirrors `FormSettingsSidebar`. Edits
 * are routed up to `DisplayDesignerInner` and merged into the `display`
 * prop fed to `DisplaySync`, which owns the single `display:update`
 * push channel for this hid. Besides label/name/bundle/description it edits
 * the display's presentation default (`defaultLabelPlacement`) and the
 * opt-in `hideEmptyFields`.
 */

const ALLOWED_FIELDS = [
    'label', 'name', 'bundle', 'description',
    'defaultLabelPlacement', 'hideEmptyFields',
] as const;

/** The display metadata this sidebar edits (loaded values merged with pending edits). */
export interface DisplayMetadata {
    label?: string;
    name?: string;
    bundle?: string;
    description?: string;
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
        <div>
            <div className={panel.headerGap}>
                <Text variant="subtitle1"><T>Display Settings</T></Text>
                <Text variant="caption" color="muted">
                    <T>Label, name and bundle of this display.</T>
                </Text>
            </div>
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
            <div className={panel.blockGap}>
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
            </div>
            <VisibilityGroupsPanel />
        </div>
    );
}
