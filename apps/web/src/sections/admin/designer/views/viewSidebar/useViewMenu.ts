import type { IMenu, IView } from 'herp-types';
import { useMemo } from 'react';
import useConfiguration from '../../../../../utils/useConfiguration';
import { getHid } from '../../../../../utils/helper';

/**
 * Locate the menu that targets this view + the menus map. Shared by
 * the sidebar's action editors and the menu block — both need the same
 * lookup to set `lockedParent` / filter the chooser to descendants.
 */
export function useViewMenu(view: IView) {
    const { data: allMenus } = useConfiguration<IMenu[]>('/menus');
    const viewHid = getHid(view._hid);
    const viewMenu = useMemo<IMenu | undefined>(() => {
        if (!allMenus || !viewHid) return undefined;
        // Normalise both sides — `target` can be a hid string, a populated
        // IValues with `_hid`, or a HerpId-shaped `{ _type, _objectId,
        // _value }` after the Fastify JSON round-trip. Using raw `String`
        // would collapse every object to `[object Object]` and match the
        // first menu it sees.
        const matches = (target: unknown): boolean => {
            const hid = getHid(target);
            return !!hid && hid === viewHid;
        };
        return allMenus.find((m) =>
            matches(m.action?.link) || matches(m.action?.edit) || matches(m.action?.display)
        );
    }, [allMenus, viewHid]);
    return {
        allMenus,
        viewMenu,
        viewMenuHid: viewMenu ? getHid(viewMenu._hid) || undefined : undefined,
    };
}
