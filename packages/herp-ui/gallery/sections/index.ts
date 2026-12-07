import type { ComponentType } from "react";
import { AlertSection } from "./AlertSection";
import { AutocompleteSection } from "./AutocompleteSection";
import { AvatarSection } from "./AvatarSection";
import { BadgeSection } from "./BadgeSection";
import { ButtonSection } from "./ButtonSection";
import { ChipSection } from "./ChipSection";
import { ContextMenuSection } from "./ContextMenuSection";
import { DatePickerSection } from "./DatePickerSection";
import { DateRangeFieldSection } from "./DateRangeFieldSection";
import { DateTimePickerSection } from "./DateTimePickerSection";
import { DetailPageSection } from "./DetailPageSection";
import { DialogSection } from "./DialogSection";
import { FlowNodeSection } from "./FlowNodeSection";
import { FieldHighlightSection } from "./FieldHighlightSection";
import { FieldRowListSection } from "./FieldRowListSection";
import { IconButtonSection } from "./IconButtonSection";
import { IconSection } from "./IconSection";
import { LayoutSection } from "./LayoutSection";
import { LinkSection } from "./LinkSection";
import { ListSection } from "./ListSection";
import { MenuSection } from "./MenuSection";
import { PageHeaderSection } from "./PageHeaderSection";
import { PresenceProposalSection } from "./PresenceProposalSection";
import { ProgressSection } from "./ProgressSection";
import { ReferenceProposalSection } from "./ReferenceProposalSection";
import { RecordWindowProposalSection } from "./RecordWindowProposalSection";
import { UnsavedChangesProposalSection } from "./UnsavedChangesProposalSection";
import { SelectSection } from "./SelectSection";
import { SwitchSection } from "./SwitchSection";
import { TableSection } from "./TableSection";
import { TabsSection } from "./TabsSection";
import { TextFieldSection } from "./TextFieldSection";
import { TextSection } from "./TextSection";
import { TimeFieldSection } from "./TimeFieldSection";
import { ToggleGroupSection } from "./ToggleGroupSection";
import { TokensSection } from "./TokensSection";
import { ToggleButtonGroupSection } from "./ToggleButtonGroupSection";
import { TooltipSection } from "./TooltipSection";

/**
 * @file Registry of the gallery sections, in display order; the toolbar links and both theme panes
 * are built from it.
 *
 * Adding a component to the gallery = one new section file in this folder plus one line in
 * `GALLERY_SECTIONS` below. A section is a component without props that shows every state of its
 * herp-ui component in `TileGroup` / `TileGrid` / `Tile` (../Tile.tsx), imports herp-ui only from
 * its public entry (`../../src`), and sets no element ids (side by side renders it twice).
 */

export interface GallerySection {
    /** Anchor id of the section, kebab-case, unique. */
    readonly id: string;
    /** Heading and toolbar link text, usually the component name. */
    readonly title: string;
    readonly component: ComponentType;
}

export const GALLERY_SECTIONS: ReadonlyArray<GallerySection> = [
    { id: "tokens", title: "Tokens", component: TokensSection },
    { id: "text", title: "Text", component: TextSection },
    { id: "layout", title: "Stack & Grid", component: LayoutSection },
    { id: "text-field", title: "TextField", component: TextFieldSection },
    { id: "select", title: "Select", component: SelectSection },
    { id: "date-picker", title: "DatePicker", component: DatePickerSection },
    { id: "time-field", title: "TimeField", component: TimeFieldSection },
    { id: "date-time-picker", title: "DateTimePicker", component: DateTimePickerSection },
    { id: "date-range-field", title: "DateRangeField", component: DateRangeFieldSection },
    { id: "field-highlight", title: "FieldHighlight", component: FieldHighlightSection },
    { id: "autocomplete", title: "Autocomplete", component: AutocompleteSection },
    { id: "button", title: "Button", component: ButtonSection },
    { id: "toggle-group", title: "ToggleGroup", component: ToggleGroupSection },
    { id: "icon-button", title: "IconButton", component: IconButtonSection },
    { id: "tooltip", title: "Tooltip", component: TooltipSection },
    { id: "link", title: "Link", component: LinkSection },
    { id: "avatar", title: "Avatar", component: AvatarSection },
    { id: "badge", title: "Badge", component: BadgeSection },
    { id: "switch", title: "Switch", component: SwitchSection },
    { id: "toggle-button-group", title: "ToggleButtonGroup", component: ToggleButtonGroupSection },
    { id: "menu", title: "Menu & Popover", component: MenuSection },
    { id: "context-menu", title: "ContextMenu", component: ContextMenuSection },
    { id: "alert", title: "Alert", component: AlertSection },
    { id: "progress", title: "Progress", component: ProgressSection },
    { id: "dialog", title: "Dialog", component: DialogSection },
    { id: "tabs", title: "Tabs", component: TabsSection },
    { id: "table", title: "Table & Checkbox", component: TableSection },
    { id: "list", title: "List & Collapse", component: ListSection },
    { id: "page-header", title: "PageHeader & more", component: PageHeaderSection },
    { id: "chip", title: "Chip", component: ChipSection },
    { id: "detail-page", title: "Detail page", component: DetailPageSection },
    { id: "field-row-list", title: "FieldRowList", component: FieldRowListSection },
    { id: "flow-node", title: "FlowNode", component: FlowNodeSection },
    { id: "presence-proposal", title: "Presence (proposal)", component: PresenceProposalSection },
    { id: "reference-proposal", title: "Reference field (proposal)", component: ReferenceProposalSection },
    { id: "record-window-proposal", title: "Record windows (proposal)", component: RecordWindowProposalSection },
    { id: "unsaved-changes-proposal", title: "Unsaved changes (proposal)", component: UnsavedChangesProposalSection },
    { id: "icon", title: "Icon", component: IconSection },
];
