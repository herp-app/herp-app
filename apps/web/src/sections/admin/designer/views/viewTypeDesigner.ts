import type { IViewTableBlockSettings, IViewTypeConfigs, ViewTypeKey } from 'herp-types';
import type { ReferenceLocation, ResourceType } from '../_shared/save/references';
import { tableViewType } from './viewTypes/tableViewType';
import { kanbanViewType } from './viewTypes/kanbanViewType';
import { cardListViewType } from './viewTypes/cardListViewType';
import { listDetailViewType } from './viewTypes/listDetailViewType';
import { plannerViewType } from './viewTypes/plannerViewType';
import { calendarViewType } from './viewTypes/calendarViewType';

/**
 * @file The view type registry of the view designer. Every view type has one entry here.
 * The entry has the texts of the view type, the picture of its tile, its action lists and its
 * references. The designer reads all of this from here. The order of the entries is the order of the tiles.
 * A new view type adds one entry here and one in viewTypeEditors.ts.
 * This file must stay free of editors and of the save store. references.ts imports it, and the
 * editors import references.ts on their way to the save store. Both in one file would be an import circle.
 */

/**
 * The types of documents the preview can load and put in the place of a hid. A field is taken from
 * the loaded view entity or from a loaded entity of the view type, an entity and a form are loaded by their hid.
 */
type ViewTypePreviewSwapType = 'menu' | 'display' | 'field' | 'entity' | 'form';

interface IViewTypeReferenceBase {
    /**
     * The path inside the configuration of the view type. It is written like the paths in references.ts.
     * "columns[].field" is the field of every column.
     */
    path: string;
}

/** A reference to a menu, a display, a field, an entity or a form. The preview can load these. */
interface IViewTypeSwapReference extends IViewTypeReferenceBase {
    /** The type of the document behind the hid. */
    refType: ViewTypePreviewSwapType;
    /**
     * The preview loads the document and puts it in the place of the hid.
     * The path can go into lists and objects, like "itemActions[]", "sources[].display" or
     * "resource.lanes.display". A "[]" here means a list.
     */
    swapInPreview?: boolean;
}

/** A reference to a document the preview can not load. */
interface IViewTypePlainReference extends IViewTypeReferenceBase {
    /** The type of the document behind the hid. */
    refType: Exclude<ResourceType, ViewTypePreviewSwapType>;
    /** The preview loads only menus, displays, fields, entities and forms. So this mark is a type error here. */
    swapInPreview?: never;
}

/** A place in the configuration of a view type that holds the hid of another document. */
export type IViewTypeReference = IViewTypeSwapReference | IViewTypePlainReference;

/** A list of actions the sidebar shows below the actions of the view. */
export interface IViewTypeActionList<K extends ViewTypeKey> {
    /** The key in the configuration of the view type that holds the menus. */
    key: Extract<keyof IViewTypeConfigs[K], string>;
    /** Title of the list. It is a translation key. */
    title: string;
    /** Text below the title. It is a translation key. */
    subtitle: string;
}

/** The flags of the switches every view type shows in the display options. */
export type ViewSharedSwitchKey = 'disableFilter' | 'disableSorting' | 'disablePagination' | 'disableBulkOperations';

/** A switch in the display options that only this view type has. */
export interface IViewTypeSettingSwitch {
    /** The flag in the block settings. The switch is on while the flag is not set. */
    key: keyof IViewTableBlockSettings;
    /** Text next to the switch. It is a translation key. */
    label: string;
}

export interface IViewTypeDesigner<K extends ViewTypeKey> {
    /** Name of the view type in lists, in the sidebar and on its tile. It is a translation key. */
    label: string;
    /** Text of the tile below the name. It is a translation key. */
    description: string;
    /** Picture of the tile. It draws into an svg with the view box 0 0 160 100. */
    Schematic: () => JSX.Element;
    /** The action lists of the view type in the sidebar. */
    actionLists: Array<IViewTypeActionList<K>>;
    /** Switches in the display options that only this view type has. */
    settingSwitches?: IViewTypeSettingSwitch[];
    /**
     * Shared switches this view type has no use for, so the sidebar does not show them.
     * Without sorting there is no default sort, without pagination no limit.
     */
    hiddenSharedSwitches?: ViewSharedSwitchKey[];
    /** Makes hids out of the loaded references in the configuration. ViewSync compares and saves this shape. */
    normalize: (config: unknown) => unknown;
    /** Every reference in the configuration. The save and the preview read them. */
    references: IViewTypeReference[];
}

export const VIEW_TYPE_DESIGNERS: { [K in ViewTypeKey]: IViewTypeDesigner<K> } = {
    table: tableViewType,
    kanban: kanbanViewType,
    cardList: cardListViewType,
    listDetail: listDetailViewType,
    planner: plannerViewType,
    calendar: calendarViewType,
};

/** The keys of all view types, in the order of the tiles. */
export const VIEW_TYPE_DESIGNER_KEYS = Object.keys(VIEW_TYPE_DESIGNERS) as ReadonlyArray<ViewTypeKey>;

/**
 * Returns the view type the designer works on. A new view has none, then it returns undefined.
 * A view should have one view type. When it has more, the first one in the order of the registry wins.
 * The runtime uses viewTypeKeyOf of herp-types, there the first key of the view wins.
 * Both give the same for a view with one view type.
 */
export function designerViewTypeKeyOf(view: { viewType?: Partial<Record<ViewTypeKey, unknown>> } | undefined): ViewTypeKey | undefined {
    const viewType = view?.viewType;
    if (!viewType) return undefined;
    return VIEW_TYPE_DESIGNER_KEYS.find((key) => !!viewType[key]);
}

/** Returns the name of the view type of a view. A view without a view type has none. */
export function viewTypeLabelOf(view: { viewType?: Partial<Record<ViewTypeKey, unknown>> } | undefined): string | undefined {
    const key = designerViewTypeKeyOf(view);
    return key ? VIEW_TYPE_DESIGNERS[key].label : undefined;
}

/**
 * Returns the references of all view types as paths of the view, for REFERENCES.view.
 * Every path starts with "viewType.<key>." and is flattened to its hid on save.
 */
export function viewTypeReferenceLocations(): ReferenceLocation[] {
    return VIEW_TYPE_DESIGNER_KEYS.flatMap((key) => VIEW_TYPE_DESIGNERS[key].references.map((reference) => ({
        path: `viewType.${key}.${reference.path}`,
        refType: reference.refType,
        flatten: true,
    })));
}

/** One key on the way from the configuration of a view type to a hid. */
export interface IViewTypePreviewStep {
    key: string;
    /** The key holds a list. The preview goes into every entry of it. */
    list: boolean;
}

/**
 * A hid in the configuration of a view type that the preview swaps for the loaded document.
 * `key` is the key that holds the hid. With `list` it holds a list of hids, not one hid.
 */
export interface IViewTypePreviewSwap extends IViewTypePreviewStep {
    viewType: ViewTypeKey;
    /**
     * The keys from the configuration down to the object that holds `key`.
     * It is empty for a key on the top level. "sources[].display" has the one parent "sources".
     */
    parents: IViewTypePreviewStep[];
}

/** Reads one part of a reference path. "sources[]" is the list below the key "sources". */
function previewStepOf(part: string): IViewTypePreviewStep {
    const list = part.endsWith('[]');
    return { key: list ? part.slice(0, -2) : part, list };
}

/** Returns what the preview swaps for documents of the given type, over all view types. */
export function viewTypePreviewSwaps(refType: ResourceType): IViewTypePreviewSwap[] {
    return VIEW_TYPE_DESIGNER_KEYS.flatMap((viewType) => VIEW_TYPE_DESIGNERS[viewType].references
        .filter((reference) => reference.swapInPreview && reference.refType === refType)
        .map((reference) => {
            const steps = reference.path.split('.').map(previewStepOf);
            const last = steps[steps.length - 1];
            return { viewType, parents: steps.slice(0, -1), key: last.key, list: last.list };
        }));
}
