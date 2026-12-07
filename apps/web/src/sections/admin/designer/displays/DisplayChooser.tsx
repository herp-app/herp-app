import type { FormActionRef } from '../../../../components/forms/FormAction';
import { Button, Icon, IconButton, Select, Tooltip } from "herp-ui";
import type { ISchema, IValues } from 'herp-types';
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
import styles from './DisplayChooser.module.css';

/**
 * @file The display chooser of the designers' settings: a kit Select of the displays with edit and
 * create buttons, the full display designer in a dialog and a small create dialog (herp-ui,
 * handover 10.10).
 */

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
        <div className={styles.row}>
            <Select
                size="small"
                className={styles.select}
                label={label ?? <T>Display</T>}
                placeholder={<T>None</T>}
                emptyOption={required ? undefined : <T>None</T>}
                options={displays.map((d) => ({
                    value: String(d._hid),
                    label: d.label || d.name || String(d._hid),
                }))}
                value={currentHid || null}
                onValueChange={(next) => onChange(next ?? '')}
                helperText={helperText}
            />
            <span className={styles.buttons}>
            <Tooltip title={t('Edit selected display')}>
                <span>
                    <IconButton
                        size="small"
                        disabled={!currentHid}
                        onClick={() => setEditHid(currentHid)}
                    >
                        <Icon name="edit" size="md" />
                    </IconButton>
                </span>
            </Tooltip>
            <Tooltip title={t('Create a new display')}>
                <IconButton size="small" onClick={() => setCreateOpen(true)}>
                    <Icon name="add" size="md" />
                </IconButton>
            </Tooltip>
            </span>
        </div>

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
            <div className={styles.designer}>
                <ScopedSectionActions>
                    <DisplayDesigner hid={editHid} />
                </ScopedSectionActions>
            </div>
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
        <div className={styles.createBody}>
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
                <div className={styles.createActions}>
                    <Button
                        variant="contained"
                        disabled={saving}
                        onClick={() => formRef.current?.saved()}
                    >
                        {saving ? <T>Creating…</T> : <T>Create</T>}
                    </Button>
                </div>
            </>}
        </div>
    </Modal>;
}
