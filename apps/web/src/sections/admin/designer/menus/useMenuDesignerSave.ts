import type { IMenu, IPersona } from 'herp-types';
import { useState, useCallback, useRef } from 'react';
import Axios from 'axios';
import Config from '../../../../Config';
import { useMenuDesignerState } from './MenuDesignerContext';
import { useT } from '../../../../components/translation/Translation';

export type SavePhase = 'idle' | 'running' | 'done' | 'aborted';

export type SaveGroupName = 'persona' | 'menu';

export interface SaveGroupState {
    name: SaveGroupName;
    label: string;
    total: number;
    done: number;
    status: 'pending' | 'in-progress' | 'done' | 'error';
}

export interface SaveLogEntry {
    id: number;
    text: string;
    kind: 'info' | 'done' | 'error';
}

export interface SaveState {
    phase: SavePhase;
    groups: SaveGroupState[];
    log: SaveLogEntry[];
    errors: string[];
}

const initialState: SaveState = { phase: 'idle', groups: [], log: [], errors: [] };

export default function useMenuDesignerSave(
    originalPersonas: IPersona[],
    originalMenus: IMenu[],
    onComplete?: () => void,
) {
    const t = useT();
    const state = useMenuDesignerState();
    const [saveState, setSaveState] = useState<SaveState>(initialState);
    const logIdRef = useRef(0);

    const save = useCallback(async () => {
        logIdRef.current = 0;

        const personas = state.personas as IPersona[];
        const menus = state.menus as IMenu[];
        const deletedPersonaIds = [...state.deletedPersonaIds];
        const deletedMenuIds = [...state.deletedMenuIds];

        const originalPersonaMap = new Map(originalPersonas.map(p => [p._hid, p]));
        const originalMenuMap = new Map(originalMenus.map(m => [m._hid, m]));

        const idMap = new Map<string, string>();
        const remap = (id: string | undefined): string | undefined => {
            if (!id) return id;
            const str = id.toString();
            return idMap.get(str) ?? str;
        };

        // Precompute diffs so the modal can render the per-group totals up
        // front (matching DesignerSaveModal's layout).
        const newPersonas = personas.filter(p => !originalPersonaMap.has(p._hid));
        const newMenus = menus.filter(m => !originalMenuMap.has(m._hid));
        const sortedNewMenus = sortByParentFirst(newMenus, menus);
        const updatedPersonas = personas.filter(p => {
            const orig = originalPersonaMap.get(p._hid);
            return orig && JSON.stringify(orig) !== JSON.stringify(p);
        });
        const updatedMenus = menus.filter(m => {
            const orig = originalMenuMap.get(m._hid);
            return orig && JSON.stringify(orig) !== JSON.stringify(m);
        });
        const menusToDelete = deletedMenuIds.filter(id => originalMenuMap.has(id));
        const personasToDelete = deletedPersonaIds.filter(id => originalPersonaMap.has(id));

        const personaTotal = newPersonas.length + updatedPersonas.length + personasToDelete.length;
        const menuTotal = sortedNewMenus.length + updatedMenus.length + menusToDelete.length;

        const groups: SaveGroupState[] = [];
        if (menuTotal > 0) groups.push({ name: 'menu', label: t('Menus'), total: menuTotal, done: 0, status: 'pending' });
        if (personaTotal > 0) groups.push({ name: 'persona', label: t('Personas'), total: personaTotal, done: 0, status: 'pending' });

        setSaveState({ phase: 'running', groups, log: [], errors: [] });

        const errors: string[] = [];

        const pushLog = (text: string, kind: SaveLogEntry['kind']) => {
            setSaveState(prev => ({
                ...prev,
                log: [...prev.log, { id: ++logIdRef.current, text, kind }],
            }));
        };

        const markGroupStart = (name: SaveGroupName) => {
            setSaveState(prev => ({
                ...prev,
                groups: prev.groups.map(g => g.name === name ? { ...g, status: 'in-progress' } : g),
            }));
        };

        const tickGroupDone = (name: SaveGroupName) => {
            setSaveState(prev => ({
                ...prev,
                groups: prev.groups.map(g => g.name === name ? { ...g, done: g.done + 1 } : g),
            }));
        };

        const markGroupError = (name: SaveGroupName) => {
            setSaveState(prev => ({
                ...prev,
                groups: prev.groups.map(g => g.name === name ? { ...g, status: 'error' } : g),
            }));
        };

        const markGroupFinished = (name: SaveGroupName) => {
            setSaveState(prev => ({
                ...prev,
                groups: prev.groups.map(g => {
                    if (g.name !== name) return g;
                    if (g.status === 'error') return g;
                    return { ...g, status: 'done' };
                }),
            }));
        };

        // ── Menus ──────────────────────────────────────────────
        if (menuTotal > 0) {
            markGroupStart('menu');

            // 1. New menus (parents first; remap temp parent IDs).
            for (const menu of sortedNewMenus) {
                pushLog(t('Creating menu "%name%"…', { '%name%': menu.label }), 'info');
                try {
                    const { _hid, ...data } = menu;
                    if (data.parent) {
                        data.parent = remap(data.parent.toString()) as any;
                    }
                    const response = await Axios.post(`${Config.backend_uri}/menus`, { ...data, type: 'menu' });
                    idMap.set(_hid, response.data._hid);
                    pushLog('  → done', 'done');
                    tickGroupDone('menu');
                } catch (e) {
                    const msg = `Error creating menu "${menu.label}"`;
                    errors.push(msg);
                    pushLog(`  ✕ ${msg}`, 'error');
                    markGroupError('menu');
                    console.error(e);
                }
            }

            // 2. Updated menus.
            for (const menu of updatedMenus) {
                pushLog(t('Updating menu "%name%"…', { '%name%': menu.label }), 'info');
                try {
                    await Axios.put(`${Config.backend_uri}/menus/${menu._hid}`, menu);
                    pushLog('  → done', 'done');
                    tickGroupDone('menu');
                } catch (e) {
                    const msg = `Error updating menu "${menu.label}"`;
                    errors.push(msg);
                    pushLog(`  ✕ ${msg}`, 'error');
                    markGroupError('menu');
                    console.error(e);
                }
            }

            // 3. Delete menus (children first — reverse the recorded order).
            for (const id of [...menusToDelete].reverse()) {
                pushLog(t('Deleting menu %id%…', { '%id%': id }), 'info');
                try {
                    await Axios.delete(`${Config.backend_uri}/menus/${id}`);
                    pushLog('  → done', 'done');
                    tickGroupDone('menu');
                } catch (e) {
                    const msg = `Error deleting menu ${id}`;
                    errors.push(msg);
                    pushLog(`  ✕ ${msg}`, 'error');
                    markGroupError('menu');
                    console.error(e);
                }
            }

            markGroupFinished('menu');
        }

        // ── Personas ───────────────────────────────────────────
        if (personaTotal > 0) {
            markGroupStart('persona');

            // 4. New personas (remap primaryMenu to real id).
            for (const persona of newPersonas) {
                pushLog(t('Creating persona "%name%"…', { '%name%': persona.label }), 'info');
                try {
                    const { _hid, ...data } = persona;
                    if (data.primaryMenu) {
                        data.primaryMenu = remap(data.primaryMenu.toString()) as any;
                    }
                    await Axios.post(`${Config.backend_uri}/personas`, { ...data, type: 'persona' });
                    pushLog('  → done', 'done');
                    tickGroupDone('persona');
                } catch (e) {
                    const msg = `Error creating persona "${persona.label}"`;
                    errors.push(msg);
                    pushLog(`  ✕ ${msg}`, 'error');
                    markGroupError('persona');
                    console.error(e);
                }
            }

            // 5. Updated personas.
            for (const persona of updatedPersonas) {
                pushLog(t('Updating persona "%name%"…', { '%name%': persona.label }), 'info');
                try {
                    await Axios.put(`${Config.backend_uri}/personas/${persona._hid}`, persona);
                    pushLog('  → done', 'done');
                    tickGroupDone('persona');
                } catch (e) {
                    const msg = `Error updating persona "${persona.label}"`;
                    errors.push(msg);
                    pushLog(`  ✕ ${msg}`, 'error');
                    markGroupError('persona');
                    console.error(e);
                }
            }

            // 6. Delete personas.
            for (const id of personasToDelete) {
                pushLog(t('Deleting persona %id%…', { '%id%': id }), 'info');
                try {
                    await Axios.delete(`${Config.backend_uri}/personas/${id}`);
                    pushLog('  → done', 'done');
                    tickGroupDone('persona');
                } catch (e) {
                    const msg = `Error deleting persona ${id}`;
                    errors.push(msg);
                    pushLog(`  ✕ ${msg}`, 'error');
                    markGroupError('persona');
                    console.error(e);
                }
            }

            markGroupFinished('persona');
        }

        if (errors.length > 0) {
            setSaveState(prev => ({ ...prev, phase: 'aborted', errors }));
        } else {
            setSaveState(prev => ({ ...prev, phase: 'done' }));
            onComplete?.();
        }
    }, [state, originalPersonas, originalMenus, onComplete, t]);

    const reset = useCallback(() => {
        setSaveState(initialState);
    }, []);

    return { save, saveState, resetSave: reset };
}


function sortByParentFirst(newMenus: IMenu[], allMenus: IMenu[]): IMenu[] {
    const getDepth = (menu: IMenu, visited = new Set<string>()): number => {
        if (!menu.parent || visited.has(menu._hid)) return 0;
        visited.add(menu._hid);
        const parent = allMenus.find(m => m._hid === menu.parent);
        if (!parent) return 0;
        return 1 + getDepth(parent, visited);
    };

    return [...newMenus].sort((a, b) => getDepth(a) - getDepth(b));
}
