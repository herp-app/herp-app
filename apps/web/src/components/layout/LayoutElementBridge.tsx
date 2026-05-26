import React from 'react';
import { useSetAtom } from 'jotai';
import { layoutElementMetaAtom, type ILayoutElementMeta } from './LayoutFormInfoContext';

interface LayoutElementBridgeProps<TSource> {
    source: TSource;
    toMeta: (source: TSource) => ILayoutElementMeta;
}

/** Generic bridge: a consumer maps its source data to a `ILayoutElementMeta` bundle (currently just
 *  `badge: ReactNode`) and pushes it into `layoutElementMetaAtom`. Layout containers (LayoutCollapse,
 *  LayoutFieldset, ...) render `meta.badge` next to their header without knowing what it represents. */
export function LayoutElementBridge<TSource>({ source, toMeta }: LayoutElementBridgeProps<TSource>) {
    const setMeta = useSetAtom(layoutElementMetaAtom);
    React.useEffect(() => {
        setMeta(toMeta(source));
    }, [source, toMeta, setMeta]);
    React.useEffect(() => {
        return () => setMeta({});
    }, [setMeta]);
    return null;
}
