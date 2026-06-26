import type { ContextContract } from 'herp-context';
import { action, contentId, contentValues, currentUser, formValues, hostContext } from 'herp-context';
import { useMemo } from 'react';
import { useLayoutEntity } from './LayoutEntityContext';

/**
 * The context contracts available to standalone element editors (text / badge /
 * …) in a layout designer — the ConfigContext analog of the former regex
 * `useStandaloneDataInputScope`.
 *
 * The designer's LOCAL data context is not the same as the LIVE one: the pill
 * picker offers schemas that represent what will be available at runtime, and
 * the ConfigContext is how we declare that per host. A dashboard is entity-less
 * — there is no host record live, so `contentId` does not exist there (only
 * `currentUser`, always published). Forms/displays do have a host record, so
 * `contentId` is offered. `formValues` / `contentValues` stay so authors can
 * reference the host record's values at runtime.
 */
export function useStandaloneConfigContracts(): ContextContract[] {
    const { entityHid, contentType } = useLayoutEntity();
    const isEntityLess = !entityHid && !!contentType; // dashboard
    return useMemo<ContextContract[]>(() => [
        formValues,
        contentValues,
        action,
        currentUser,
        // The host's config-declared extra keys (only shown when the host
        // actually publishes a `contextSchema` into the designer chain).
        hostContext,
        // No host record in an entity-less dashboard → contentId isn't live.
        ...(isEntityLess ? [] : [contentId]),
    ], [isEntityLess]);
}
