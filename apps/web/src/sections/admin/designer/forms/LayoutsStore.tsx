import type { ILayout, IValues } from 'herp-types';
import { createContext, useContext, useMemo } from 'react';
import { getHid } from '../../../../utils/helper';

export interface ILayoutEmbeddedItem extends IValues {
    name: string;
    label: string;
    bundle: string;
    embeddedType: {
        microservice?: { microservice: any; endpoint: string };
        custom?: { url: string };
    };
}

interface ILayoutsStore {
    layouts: ILayout[];
    templates: ILayout[];
    embedded: ILayoutEmbeddedItem[];
    getByHid: (hid: string) => ILayout | undefined;
    getEmbeddedByHid: (hid: string) => ILayoutEmbeddedItem | undefined;
}

const LayoutsStoreContext = createContext<ILayoutsStore>({
    layouts: [],
    templates: [],
    embedded: [],
    getByHid: () => undefined,
    getEmbeddedByHid: () => undefined,
});

export function LayoutsStoreProvider({ layouts, embedded, children }: { layouts: ILayout[]; embedded?: ILayoutEmbeddedItem[]; children: React.ReactNode }) {
    const store = useMemo<ILayoutsStore>(() => {
        const byHid = new Map(layouts.map(l => [l._hid.toString(), l]));
        const embeddedByHid = new Map((embedded ?? []).map(e => [getHid(e), e]));
        return {
            layouts,
            templates: layouts.filter(l => l.template),
            embedded: embedded ?? [],
            getByHid: (hid: string) => byHid.get(hid),
            getEmbeddedByHid: (hid: string) => embeddedByHid.get(hid),
        };
    }, [layouts, embedded]);

    return (
        <LayoutsStoreContext.Provider value={store}>
            {children}
        </LayoutsStoreContext.Provider>
    );
}

export function useLayoutsStore() {
    return useContext(LayoutsStoreContext);
}
