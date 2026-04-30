import type { FormActionRef } from '../../../../components/forms/FormAction';
import type { IEntity, ISchema, IValues } from 'herp-types';
import { Button, Dialog, DialogActions, DialogContent, DialogTitle } from '@mui/material';
import { useMemo, useRef, useState } from 'react';
import Form from '../../../../components/forms/Form';
import T from '../../../../components/translation/Translation';
import { getBundleName } from '../../../../utils/helper';
import generateTemporaryHid from '../../../../utils/generateTemporaryHid';

type Props = {
    open: boolean;
    entity: IEntity;
    currentContentId?: string;
    onClose: () => void;
    onSelect: (contentId: string | undefined) => void;
};

/** Lets the user pick a content of `entity` to preview the design with real values.
 *  Renders a single reference field via the standard `<Form>` component — its default
 *  reference input widget loads/searches content automatically (no custom dropdown). */
export default function DisplayPreviewContentModal({ open, entity, currentContentId, onClose, onSelect }: Props) {
    const actionRef = useRef<FormActionRef>(null);
    const [selectedHid, setSelectedHid] = useState<string | undefined>(currentContentId);

    const bundleName = getBundleName(entity.bundle);
    const referenceType = `Content__${bundleName}__${entity.name}`;

    const schema: ISchema = useMemo(() => ({
        content: {
            _hid: generateTemporaryHid('Field__reference'),
            type: 'field',
            fieldType: 'reference',
            name: 'content',
            label: 'Preview Content',
            bundle: entity.bundle,
            reference: { type: referenceType },
            optional: true,
        } as any,
    }), [entity.bundle, referenceType]);

    const values: IValues = useMemo(() => ({ _hid: '', content: currentContentId ?? null }), [currentContentId]);

    const handleChange = (changed: IValues) => {
        const v = changed.content;
        if (!v) {
            setSelectedHid(undefined);
            return;
        }
        if (typeof v === 'string') {
            setSelectedHid(v);
        } else if (typeof v === 'object' && (v as { _hid?: { toString(): string } | string })._hid) {
            setSelectedHid(((v as any)._hid).toString());
        }
    };

    return (
        <Dialog open={open} onClose={onClose} maxWidth="sm" fullWidth>
            <DialogTitle><T>Preview with content</T></DialogTitle>
            <DialogContent>
                <Form
                    hid="displayPreviewContentPick"
                    name="displayPreviewContentPick"
                    key={`${entity._hid.toString()}:${currentContentId ?? ''}`}
                    schema={schema}
                    values={values}
                    actionRef={actionRef}
                    onChange={handleChange}
                />
            </DialogContent>
            <DialogActions>
                <Button onClick={() => { onSelect(undefined); onClose(); }}><T>Clear</T></Button>
                <Button onClick={onClose}><T>Cancel</T></Button>
                <Button variant="contained" disabled={!selectedHid} onClick={() => { onSelect(selectedHid); onClose(); }}>
                    <T>Use this content</T>
                </Button>
            </DialogActions>
        </Dialog>
    );
}
