import type { ISchema, IValues } from 'herp-types';
import { Text } from "herp-ui";
import type { FormActionRef } from '../../../../components/forms/FormAction';
import { Box } from '@mui/material';
import { useMemo, useRef } from 'react';
import Form from '../../../../components/forms/Form';
import T from '../../../../components/translation/Translation';
import useConfiguration from '../../../../utils/useConfiguration';
import LoadingConfiguration from '../../../../ui/loadingIndicators/LoadingConfiguration';

const ALLOWED_FIELDS = ['label', 'name', 'bundle', 'description'] as const;

export interface ViewSettingsSidebarProps {
    metadata: { label?: string; name?: string; bundle?: string; description?: string };
    onMetadataChange: (next: IValues) => void;
}

/**
 * View-level metadata editor — mirrors `DashboardSettingsSidebar`.
 * Edits route up to `ViewDesignerInner` and merge into the view prop
 * fed to `ViewSync`.
 */
export default function ViewSettingsSidebar({ metadata, onMetadataChange }: ViewSettingsSidebarProps) {
    const { data: schemaLoaded } = useConfiguration<{ schema: ISchema }>('/views/schema');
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
                <Text variant="subtitle1"><T>View Settings</T></Text>
                <Text variant="caption" color="muted">
                    <T>Label, name and bundle of this view.</T>
                </Text>
            </Box>
            <Form
                hid="viewSettings"
                name="viewSettings"
                schema={schemaForForm}
                values={metadata as IValues}
                onChange={onMetadataChange}
                actionRef={formActionRef}
            />
        </Box>
    );
}
