import { useState, useCallback } from 'react';
import Axios from 'axios';
import Config from '../../../../Config';
import { useLayoutDesignerState } from './LayoutDesignerContext';
import { useT } from '../../../../components/translation/Translation';
import { normalizeLayoutRoot } from '../_shared/layout/normalizeLayoutRoot';

export type SaveStatus = 'idle' | 'saving' | 'success' | 'error';

interface SaveState {
    status: SaveStatus;
    message: string;
    errors: string[];
}

export default function useLayoutDesignerSave(onComplete?: () => void, onCreated?: (hid: string) => void) {
    const t = useT();
    const state = useLayoutDesignerState();
    const [saveState, setSaveState] = useState<SaveState>({
        status: 'idle',
        message: '',
        errors: [],
    });

    const save = useCallback(async () => {
        const errors: string[] = [];
        setSaveState({ status: 'saving', message: t('Saving layout...'), errors: [] });

        // Normalize so every region carries `elements: []` — the backend
        // schema's create-mode validation rejects layouts where a region
        // is missing the key (would silently survive update-mode but break
        // on the next yml reload).
        const root = normalizeLayoutRoot(state.root);
        const _hid = state._hid;

        const payload = {
            type: 'layout' as const,
            name: state.name,
            label: state.label,
            bundle: state.bundle,
            ...(state.template ? { template: true } : {}),
            root,
            // Sent whenever the layout has one: an update keeps the stored value of an omitted key.
            ...(state.sidebarRail ? { sidebarRail: state.sidebarRail } : {}),
        };

        try {
            if (_hid) {
                await Axios.put(`${Config.backend_uri}/layouts/${_hid}`, payload);
            } else {
                const res = await Axios.post(`${Config.backend_uri}/layouts`, payload);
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
