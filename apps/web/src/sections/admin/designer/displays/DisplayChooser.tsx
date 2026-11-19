import type { FormActionRef } from '../../../../components/forms/FormAction';
import { Button, IconButton } from "herp-ui";
import type { ISchema, IValues } from 'herp-types';
import { Box, MenuItem, TextField, Tooltip } from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import EditIcon from '@mui/icons-material/Edit';
import { useMemo, useRef, useState } from 'react';
import Axios from 'axios';
import Config from '../../../../Config';
import { queryClient } from '../../../../Initializer';
import T, { useT } from '../../../../components/translation/Translation';
import useConfiguration from '../../../../utils/useConfiguration';
import { getHid } from '../../../../utils/helper';
import { Modal } from '../../../../app/modal/Modal';
import { ScopedSectionActions } from '../../../../ui/section/ScopedSectionActions';
import LoadingConfiguration from '../../../../ui/loadingIndicators/LoadingConfiguration';
import Form from '../../../../components/forms/Form';
import { buildCreateSchema } from '../_shared/buildCreateSchema';
import DisplayDesigner from './DisplayDesigner';
import outer from "../../../../ui/spacing/outerSpacing.module.css";

interface PickableDisplay { _hid: IValues['_hid']; label?: string; name?: string }

export interface DisplayChooserProps {
    /** Selected display — a hid string or a populated display object. */
    value?: string | { _hid: unknown } | undefined;
    /** Fired with the chosen / newly-created display hid (or '' when cleared). */
    onChange: (hid: string) => void;
    /** Restrict the picker list to one entity and prefill a new display's
     *  entity. When omitted the picker lists all displays and the create
     *  form exposes the entity field. */
    entityHid?: string;
    /** Bundle a newly-created display lands in. Falls back to the create
     *  form's own bundle field when unset. */
    bundle?: string;
    label?: React.ReactNode;
    helperText?: React.ReactNode;
    /** Hide the empty "None" option (default shows it). */
    required?: boolean;
}

/**
 * Generic Display picker with inline create + edit. Selects an existing
 * Display (optionally scoped to an entity), opens a modal to CREATE a new
 * one (then selects + opens it), or opens the full `DisplayDesigner` in a
 * modal to EDIT the selected one. Displays are first-class resources saved
 * on their own (via the embedded designer / a direct POST) — this component
 * only ever hands the host a display hid, so it drops into any designer
 * sidebar (cardList / kanban cardDisplay / display elements / …).
 */
export default function DisplayChooser({
    value, onChange, entityHid, bundle, label, helperText, required,
}: DisplayChooserProps) {
    const t = useT();
    const currentHid = getHid(value as never) || '';

    const displaysEndpoint = entityHid
        ? `/displays?filter={"_hid": "", "fields": {"entity": {"$eq": "${entityHid}"}}}`
        : `/displays`;
    const { data: displaysResp } = useConfiguration<{ data: PickableDisplay[] }>(displaysEndpoint);
    const displays = displaysResp?.data ?? [];

    const [createOpen, setCreateOpen] = useState(false);
    const [editHid, setEditHid] = useState<string | undefined>(undefined);

    const refreshDisplays = () => {
        queryClient.invalidateQueries({ predicate: (q) => String(q.queryKey?.[0] ?? '').startsWith('/displays') });
    };

    const closeEdit = () => {
        // Label / layout may have changed — refresh the picker list.
        refreshDisplays();
        setEditHid(undefined);
    };

    return <>
        <Box sx={{ display: 'flex', alignItems: 'flex-start', gap: 0.5 }}>
            <TextField
                select
                size="small"
                fullWidth
                label={(label ?? <T>Display</T>) as unknown as string}
                value={currentHid}
                onChange={(e) => onChange(e.target.value)}
                SelectProps={{ displayEmpty: true }}
                helperText={helperText}
            >
                {!required && <MenuItem value=""><em><T>None</T></em></MenuItem>}
                {displays.map((d) => (
                    <MenuItem key={String(d._hid)} value={String(d._hid)}>
                        {d.label || d.name || String(d._hid)}
                    </MenuItem>
                ))}
            </TextField>
            <Tooltip title={t('Edit selected display')}>
                <span>
                    <IconButton
                        size="small"
                        disabled={!currentHid}
                        onClick={() => setEditHid(currentHid)} className={outer.mt05}
                    >
                        <EditIcon fontSize="small" />
                    </IconButton>
                </span>
            </Tooltip>
            <Tooltip title={t('Create a new display')}>
                <IconButton size="small" onClick={() => setCreateOpen(true)} className={outer.mt05}>
                    <AddIcon fontSize="small" />
                </IconButton>
            </Tooltip>
        </Box>

        {createOpen && <DisplayCreateModal
            entityHid={entityHid}
            bundle={bundle}
            onClose={() => setCreateOpen(false)}
            onCreated={(hid) => {
                setCreateOpen(false);
                onChange(hid);
                // Jump straight into designing the fresh (empty) display.
                setEditHid(hid);
            }}
        />}

        {editHid && <Modal
            open={!!editHid}
            label={t('Edit display')}
            size="fullscreen"
            showApply={false}
            onClose={closeEdit}
        >
            <Box sx={{ height: '100%', display: 'flex', flexDirection: 'column' }}>
                <ScopedSectionActions>
                    <DisplayDesigner hid={editHid} />
                </ScopedSectionActions>
            </Box>
        </Modal>}
    </>;
}

/**
 * Small create-a-display modal — mirrors DisplayCreateForm's POST but returns
 * the new hid to the chooser via `onCreated` instead of navigating away.
 */
function DisplayCreateModal({
    entityHid, bundle, onClose, onCreated,
}: {
    entityHid?: string;
    bundle?: string;
    onClose: () => void;
    onCreated: (hid: string) => void;
}) {
    const t = useT();
    const { data: schemaLoaded } = useConfiguration<{ schema: ISchema }>('/displays/schema');
    const formRef = useRef<FormActionRef>(null);
    const [saving, setSaving] = useState(false);

    // Drop the entity + bundle fields from the form only when we can supply
    // them ourselves (an entity scope was passed); otherwise let the user pick.
    const createSchema = useMemo(
        () => schemaLoaded ? buildCreateSchema(schemaLoaded.schema, { omitEntityAndBundle: !!entityHid }) : undefined,
        [schemaLoaded, entityHid],
    );

    return <Modal open label={t('Create a new display')} size="sm" showApply={false} onClose={onClose}>
        <Box sx={{ p: 2 }}>
            {!createSchema ? <LoadingConfiguration /> : <>
                <Form
                    hid="displayChooserCreate"
                    key="displayChooserCreate"
                    name="displayChooserCreate"
                    schema={createSchema}
                    onSubmit={async (values: IValues) => {
                        setSaving(true);
                        try {
                            const payload: IValues = {
                                ...values,
                                entity: (values.entity ?? entityHid) as IValues['_hid'],
                                bundle: (values.bundle ?? bundle) as IValues['_hid'],
                            };
                            const res = await Axios.post<IValues>(`${Config.backend_uri}/displays`, payload);
                            queryClient.invalidateQueries({ predicate: (q) => String(q.queryKey?.[0] ?? '').startsWith('/displays') });
                            const newHid = res?.data?._hid ? String(res.data._hid) : '';
                            if (newHid) onCreated(newHid);
                        } catch (e) {
                            console.log('Error creating a display', e);
                        } finally {
                            setSaving(false);
                        }
                    }}
                    actionRef={formRef}
                />
                <Box sx={{ mt: 2, display: 'flex', justifyContent: 'flex-end' }}>
                    <Button
                        variant="contained"
                        disabled={saving}
                        onClick={() => formRef.current?.saved()}
                    >
                        {saving ? <T>Creating…</T> : <T>Create</T>}
                    </Button>
                </Box>
            </>}
        </Box>
    </Modal>;
}
