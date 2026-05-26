import type { IView } from 'herp-types';
import { getHid } from '../../../../../utils/helper';

export function extractActionHids(actions: IView['actions']): string[] {
    if (!actions) return [];
    return actions
        .map((a) => getHid(a))
        .filter((hid): hid is string => !!hid);
}
