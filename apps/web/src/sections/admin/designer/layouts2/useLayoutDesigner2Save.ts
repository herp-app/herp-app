import { useState, useCallback } from 'react';
import { getUntrackedObject } from 'react-tracked';
import Axios from 'axios';
import Config from '../../../../Config';
import { useLayoutDesigner2State } from './LayoutDesigner2Context';
import { t } from '../../../../components/translation/Translation';

export type SaveStatus = 'idle' | 'saving' | 'success' | 'error';

interface SaveState {
    status: SaveStatus;
    message: string;
    errors: string[];
}

export default function useLayoutDesigner2Save(onComplete?: () => void, onCreated?: (hid: string) => void) {
    const state = useLayoutDesigner2State();
    const [saveState, setSaveState] = useState<SaveState>({
        status: 'idle',
        message: '',
        errors: [],
    });

    const save = useCallback(async () => {
        const errors: string[] = [];
        setSaveState({ status: 'saving', message: t('Saving layout...'), errors: [] });

        const root = getUntrackedObject(state.root) ?? state.root;
        const _hid = state._hid;

        const payload = {
            type: 'layout2' as const,
            name: state.name,
            label: state.label,
            bundle: state.bundle,
            ...(state.template ? { template: true } : {}),
            root,
        };

        try {
            if (_hid) {
                await Axios.put(`${Config.backend_uri}/layouts2/${_hid}`, payload);
            } else {
                const res = await Axios.post(`${Config.backend_uri}/layouts2`, payload);
                // After creation, update state with the new _hid so subsequent saves use PUT
                if (res.data?._hid) {
                    onCreated?.(res.data._hid);
                }
            }
        } catch (e: any) {
            const msg = e?.response?.data?.message ?? e?.message ?? 'Unknown error';
            errors.push(msg);
        }

        if (errors.length > 0) {
            setSaveState({ status: 'error', message: t('Could not save layout'), errors });
        } else {
            setSaveState({ status: 'success', message: t('Layout saved successfully'), errors: [] });
            onComplete?.();
        }
    }, [state, onComplete, onCreated]);

    const resetSave = useCallback(() => {
        setSaveState({ status: 'idle', message: '', errors: [] });
    }, []);

    return { save, saveState, resetSave };
}
