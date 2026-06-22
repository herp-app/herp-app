import { createContext, useContext } from 'react';

/**
 * Provides the host scope for the layout designer's node Visibility editor
 * (`LayoutDesignerElementSettings`) without prop-drilling through the whole
 * designer stack. Provided by each *DesignerInner; consumed where needed.
 *
 *  - Form / Display: `entityHid` of the host entity (the consumer resolves it
 *    to a `Content__bundle__entity` content type for the filter builder).
 *  - Dashboard: entity-less, but user-based conditions still make sense — so a
 *    fixed `contentType` (the users entity) is provided directly. Content-
 *    specific filters don't apply there.
 *
 * Note: no `source` here. The condition's evaluation source is decided at
 * render (`useLayoutVisibility` defaults to form → content → user), so a
 * dashboard's user-field filter resolves against `currentUser` automatically.
 */
export interface LayoutEntityValue {
    entityHid?: string;
    /** Pre-resolved content type, used instead of `entityHid` (e.g. dashboards
     *  point at the users entity for user-based conditions). */
    contentType?: string;
}

const LayoutEntityContext = createContext<LayoutEntityValue>({});

export const LayoutEntityProvider = LayoutEntityContext.Provider;

export function useLayoutEntity(): LayoutEntityValue {
    return useContext(LayoutEntityContext);
}
