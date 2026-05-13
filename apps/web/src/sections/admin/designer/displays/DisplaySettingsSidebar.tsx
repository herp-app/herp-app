import type { ISchema, IValues } from 'herp-types';
import type { FormActionRef } from '../../../../components/forms/FormAction';
import { Box, Typography } from '@mui/material';
import { useMemo, useRef } from 'react';
import Form from '../../../../components/forms/Form';
import T from '../../../../components/translation/Translation';
import useConfiguration from '../../../../utils/useConfiguration';
import LoadingConfiguration from '../../../../ui/loadingIndicators/LoadingConfiguration';

/**
 * Display-level metadata editor — mirrors `FormSettingsSidebar`. Edits
 * are routed up to `DisplayDesignerInner` and merged into the `display`
 * prop fed to `DisplaySync`, which owns the single `display:update`
 * push channel for this hid.
 */

const ALLOWED_FIELDS = ['label', 'name', 'bundle', 'description'] as const;

export interface DisplaySettingsSidebarProps {
    metadata: { label?: string; name?: string; bundle?: string; description?: string };
    onMetadataChange: (next: IValues) => void;
}

export default function DisplaySettingsSidebar({ metadata, onMetadataChange }: DisplaySettingsSidebarProps) {
    const { data: schemaLoaded } = useConfiguration<{ schema: ISchema }>('/displays/schema');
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
        </Box>
    );
}
