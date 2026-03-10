import type { IMenu, IPersona } from 'herp-types';
import { useState, useCallback } from 'react';
import { getUntrackedObject } from 'react-tracked';
import Axios from 'axios';
import Config from '../../../../Config';
import { useMenuDesignerState } from './MenuDesignerContext';
import { t } from '../../../../components/translation/Translation';

export type SaveStatus = 'idle' | 'saving' | 'success' | 'error';

interface SaveState {
    status: SaveStatus;
    message: string;
    errors: string[];
}

export default function useMenuDesignerSave(
    originalPersonas: IPersona[],
    originalMenus: IMenu[],
    onComplete?: () => void,
) {
    const state = useMenuDesignerState();
    const [saveState, setSaveState] = useState<SaveState>({
        status: 'idle',
        message: '',
        errors: [],
    });

    const save = useCallback(async () => {
        const errors: string[] = [];
        setSaveState({ status: 'saving', message: t('Preparing changes...'), errors: [] });

        // Get untracked copies of state
        const personas = (getUntrackedObject(state.personas) ?? state.personas) as IPersona[];
        const menus = (getUntrackedObject(state.menus) ?? state.menus) as IMenu[];
        const deletedPersonaIds = [...state.deletedPersonaIds];
        const deletedMenuIds = [...state.deletedMenuIds];

        // Diff: find new, updated, deleted
        const originalPersonaMap = new Map(originalPersonas.map(p => [p._hid, p]));
        const originalMenuMap = new Map(originalMenus.map(m => [m._hid, m]));

        // Temporary ID → real backend ID mapping
        const idMap = new Map<string, string>();
        const remap = (id: string | undefined): string | undefined => {
            if (!id) return id;
            const str = id.toString();
            return idMap.get(str) ?? str;
        };

        const newPersonas = personas.filter(p => !originalPersonaMap.has(p._hid));

        // 1. Create root menus for new personas
        //    New personas reference a temporary primaryMenu ID (e.g. "Menu.root-new-xxx")
        //    that doesn't exist as a real menu entry. Create it first.
        for (const persona of newPersonas) {
            const primaryMenu = persona.primaryMenu?.toString();
            if (primaryMenu && !originalMenuMap.has(primaryMenu)) {
                try {
                    setSaveState(s => ({ ...s, message: t('Creating root menu for %name%', { '%name%': persona.label }) }));
                    const rootMenuData = {
                        type: "menu",
                        bundle: persona.bundle,
                        name: `root-${persona.name}`,
                        label: persona.label,
                        weight: 0,
                        action: { _hid: "" },
                    };
                    const response = await Axios.post(`${Config.backend_uri}/menus`, rootMenuData);
                    idMap.set(primaryMenu, response.data._hid);
                } catch (e) {
                    errors.push(`Error creating root menu for persona "${persona.label}"`);
                    console.error(e);
                }
            }
        }

        // 2. New Menus (create parents first by sorting by depth, remap parent IDs)
        const newMenus = menus.filter(m => !originalMenuMap.has(m._hid));
        const sortedNewMenus = sortByParentFirst(newMenus, menus);
        for (const menu of sortedNewMenus) {
            try {
                setSaveState(s => ({ ...s, message: t('Creating menu %name%', { '%name%': menu.label }) }));
                const { _hid, ...data } = menu;
                if (data.parent) {
                    data.parent = remap(data.parent.toString()) as any;
                }
                const response = await Axios.post(`${Config.backend_uri}/menus`, { ...data, type: "menu" });
                idMap.set(_hid, response.data._hid);
            } catch (e) {
                errors.push(`Error creating menu "${menu.label}"`);
                console.error(e);
            }
        }

        // 3. New Personas (create, remap primaryMenu to real ID)
        for (const persona of newPersonas) {
            try {
                setSaveState(s => ({ ...s, message: t('Creating persona %name%', { '%name%': persona.label }) }));
                const { _hid, ...data } = persona;
                if (data.primaryMenu) {
                    data.primaryMenu = remap(data.primaryMenu.toString()) as any;
                }
                await Axios.post(`${Config.backend_uri}/personas`, { ...data, type: "persona" });
            } catch (e) {
                errors.push(`Error creating persona "${persona.label}"`);
                console.error(e);
            }
        }

        // 4. Updated Personas
        const updatedPersonas = personas.filter(p => {
            const orig = originalPersonaMap.get(p._hid);
            return orig && JSON.stringify(orig) !== JSON.stringify(p);
        });
        for (const persona of updatedPersonas) {
            try {
                setSaveState(s => ({ ...s, message: t('Updating persona %name%', { '%name%': persona.label }) }));
                await Axios.put(`${Config.backend_uri}/personas/${persona._hid}`, persona);
            } catch (e) {
                errors.push(`Error updating persona "${persona.label}"`);
                console.error(e);
            }
        }

        // 5. Updated Menus
        const updatedMenus = menus.filter(m => {
            const orig = originalMenuMap.get(m._hid);
            return orig && JSON.stringify(orig) !== JSON.stringify(m);
        });
        for (const menu of updatedMenus) {
            try {
                setSaveState(s => ({ ...s, message: t('Updating menu %name%', { '%name%': menu.label }) }));
                await Axios.put(`${Config.backend_uri}/menus/${menu._hid}`, menu);
            } catch (e) {
                errors.push(`Error updating menu "${menu.label}"`);
                console.error(e);
            }
        }

        // 6. Delete Menus (children first)
        const menusToDelete = deletedMenuIds.filter(id => originalMenuMap.has(id));
        for (const id of menusToDelete.reverse()) {
            try {
                setSaveState(s => ({ ...s, message: t('Deleting menu...') }));
                await Axios.delete(`${Config.backend_uri}/menus/${id}`);
            } catch (e) {
                errors.push(`Error deleting menu ${id}`);
                console.error(e);
            }
        }

        // 7. Delete Personas
        const personasToDelete = deletedPersonaIds.filter(id => originalPersonaMap.has(id));
        for (const id of personasToDelete) {
            try {
                setSaveState(s => ({ ...s, message: t('Deleting persona...') }));
                await Axios.delete(`${Config.backend_uri}/personas/${id}`);
            } catch (e) {
                errors.push(`Error deleting persona ${id}`);
                console.error(e);
            }
        }

        if (errors.length > 0) {
            setSaveState({ status: 'error', message: t('Some changes could not be saved'), errors });
        } else {
            setSaveState({ status: 'success', message: t('Saved your changes successfully'), errors: [] });
            onComplete?.();
        }
    }, [state, originalPersonas, originalMenus, onComplete]);

    const reset = useCallback(() => {
        setSaveState({ status: 'idle', message: '', errors: [] });
    }, []);

    return { save, saveState, resetSave: reset };
}


function sortByParentFirst(newMenus: IMenu[], allMenus: IMenu[]): IMenu[] {
    // Calculate depth for each new menu
    const getDepth = (menu: IMenu, visited = new Set<string>()): number => {
        if (!menu.parent || visited.has(menu._hid)) return 0;
        visited.add(menu._hid);
        const parent = allMenus.find(m => m._hid === menu.parent);
        if (!parent) return 0;
        return 1 + getDepth(parent, visited);
    };

    return [...newMenus].sort((a, b) => getDepth(a) - getDepth(b));
}
