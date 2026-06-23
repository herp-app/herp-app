import type { IDataInputScope } from 'herp-types';
import { useLayoutEntity } from './LayoutEntityContext';

/**
 * Data-input pill scope for standalone element editors (text / badge / …).
 *
 * The designer's LOCAL data context is not the same as the LIVE one: the
 * pill picker offers schemas that represent what will be available at runtime,
 * and the scope lever is how we declare that per host. A dashboard is
 * entity-less — there is no host record live, so `contentId` does not exist
 * there (only `currentUser`, which is always published). Forms/displays do
 * have a host record, so `contentId` is offered.
 *
 * `currentUser` is always available (published at the root); `formValues` /
 * `contentValues` stay in scope so authors can reference the host record's
 * values at runtime.
 */
export function useStandaloneDataInputScope(): IDataInputScope {
    const { entityHid, contentType } = useLayoutEntity();
    const isEntityLess = !entityHid && !!contentType; // dashboard

    return {
        contextKeys: [
            /^formValues$/,
            /^contentValues$/,
            /^action$/,
            /^currentUser$/,
            // No host record in an entity-less dashboard → contentId isn't live.
            ...(isEntityLess ? [] : [/^contentId$/]),
        ],
        excludeContextKeys: [/^__/],
    };
}
