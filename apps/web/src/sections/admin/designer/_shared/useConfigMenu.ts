import type { IMenu } from 'herp-types';
import { useMemo } from 'react';
import useConfiguration from '../../../../utils/useConfiguration';
import { getHid } from '../../../../utils/helper';

/**
 * Locate the menu that targets a given config (form / display) hid + the
 * full menus map. Generalises `useViewMenu` so the header-action editors in
 * the form / display designers can hang created actions under the config's
 * nav menu (matching how view actions attach under the view's menu).
 */
export function useConfigMenu(configHid: string | undefined) {
    const { data: allMenus } = useConfiguration<IMenu[]>('/menus');
    const hid = getHid(configHid);
    const menu = useMemo<IMenu | undefined>(() => {
        if (!allMenus || !hid) return undefined;
        const matches = (target: unknown): boolean => {
            const h = getHid(target);
            return !!h && h === hid;
        };
        return allMenus.find((m) =>
            matches(m.action?.link) || matches(m.action?.edit) || matches(m.action?.display)
        );
    }, [allMenus, hid]);
    return {
        allMenus,
        parentMenuHid: menu ? getHid(menu._hid) || undefined : undefined,
    };
}
