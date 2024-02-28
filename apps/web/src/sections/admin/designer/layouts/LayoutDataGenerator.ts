import { ILayout, ILayoutColumn } from "../../../../components/layout/ILayout";
import generateTemporaryHid from "../../../../utils/generateTemporaryHid";

const getNewRow = (columns: ILayoutColumn[] = []) => ({
    _hid: new Date().toISOString(),
    columns,
});

const getNewColumn = (sizeToSet: ILayoutColumn["size"] = 12, regionName?: string) => ({
    content: {
        region: regionName ? { _hid: new Date().toISOString(), name: regionName } : undefined,
    },
    size: sizeToSet,
});

type DefaultLayoutMeta = Pick<ILayout, "bundle" | "name" | "label">;

const getNewLayout: (defaultMeta: DefaultLayoutMeta) => ILayout = (defaultMeta) => {
    return {
        _hid: generateTemporaryHid("Layout"),
        type: "layout",
        bundle: defaultMeta.bundle,
        name: defaultMeta.name,
        label: defaultMeta.label,
        rows: [getNewRow([getNewColumn(12, "region1")])],
    }
}

export {
    getNewColumn,
    getNewRow,
    getNewLayout,
}