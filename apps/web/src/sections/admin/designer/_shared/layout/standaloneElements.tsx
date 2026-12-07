import type { ILayoutSlotElement, ITimeline } from 'herp-types';
import { Icon, Text } from "herp-ui";
import { LayoutElementDraggable } from '../field/FieldDraggables';
import { TextElementSettings } from './TextElementSettings';
import { DisplayElementSettings } from './DisplayElementSettings';
import { ViewElementSettings } from './ViewElementSettings';
import { TimelineElementSettings } from './TimelineElementSettings';
import { BadgeElementSettings } from './BadgeElementSettings';
import { MessageElementSettings } from './MessageElementSettings';
import { TitleElementSettings } from './TitleElementSettings';
import { WorkflowActionsElementSettings } from './WorkflowActionsElementSettings';
import { FieldsetElementSettings } from './FieldsetElementSettings';
import { TabsElementSettings } from './TabsElementSettings';
import LayoutText from '../../../../../components/layout/LayoutText';
import LayoutView from '../../../../../components/layout/LayoutView';
import LayoutDisplay from '../../../../../components/layout/LayoutDisplay';
import LayoutBadge from '../../../../../components/layout/LayoutBadge';
import LayoutMessage from '../../../../../components/layout/LayoutMessage';
import useConfiguration from '../../../../../utils/useConfiguration';
import { getHid, isHidOrTempId } from '../../../../../utils/helper';
import u from "../../../../../ui/layout/utils.module.css";
import styles from "./standaloneElements.module.css";

/**
 * @file The standalone slot elements of the designers (text, display, view, timeline, a card and
 * more). It holds their palette, their canvas previews, their empty blocks and their settings panels.
 * A card (`fieldset`) and tabs (`tabs`) are containers: the placer shows their inner slots (the card's
 * content, one per tab) as drop zones below them.
 */

/**
 * Single source of truth for the "standalone" slot-element variants — the ones a
 * user drags from a palette into a slot WITHOUT a pre-bound target hid
 * (text / display / view / timeline; `field` and `embeddedLayout` always carry a
 * target and use their own paths). Every designer (form / display / dashboard)
 * reads this registry, so adding an element is one entry here plus its herp-types
 * variant arm and its runtime renderer (Layout.tsx). No more 3× wiring.
 */
export type StandaloneKind = 'text' | 'display' | 'view' | 'timeline' | 'badge' | 'message' | 'versions' | 'usages' | 'workflowActions' | 'fieldset' | 'tabs';

interface StandaloneElementDef {
    kind: StandaloneKind;
    label: string;
    description: string;
    /** Material Icons ligature of the element (palette card, canvas card). */
    icon: string;
    /** The empty element block dropped before first configuration. */
    empty(): ILayoutSlotElement;
    /** The right-sidebar settings panel for this variant. Returns null when the
     *  element's variant payload is absent (kind mismatch). */
    renderSettings(
        element: ILayoutSlotElement,
        update: (next: ILayoutSlotElement) => void,
    ): React.ReactNode | null;
    /** Placeholder shown on the designer canvas while unconfigured. */
    placeholder: string;
    /** Whether the element has enough config to render a live canvas preview. */
    isConfigured(element: ILayoutSlotElement): boolean;
    /** The designer-canvas preview node (assumes `isConfigured`). */
    renderCanvas(element: ILayoutSlotElement): React.ReactNode;
}

export const STANDALONE_ELEMENTS: StandaloneElementDef[] = [
    {
        kind: 'text',
        label: 'Text',
        description: 'Inline markdown block',
        icon: 'text_fields',
        empty: () => ({ text: { body: '' } }),
        renderSettings: (el, update) =>
            el.text ? <TextElementSettings value={el.text} onChange={(next) => update({ text: next })} /> : null,
        placeholder: 'Text — click to edit body',
        isConfigured: (el) => !!el.text?.body,
        renderCanvas: (el) => <LayoutText text={el.text!} />,
    },
    {
        kind: 'display',
        label: 'Display',
        description: 'Embedded display of a content record',
        icon: 'visibility',
        empty: () => ({ display: { displayReference: '', contentId: '' } }),
        renderSettings: (el, update) =>
            el.display ? <DisplayElementSettings value={el.display} onChange={(next) => update({ display: next })} /> : null,
        placeholder: 'Display — pick a display + content',
        isConfigured: (el) => !!el.display?.displayReference && !!el.display?.contentId,
        renderCanvas: (el) => <LayoutDisplay display={el.display!} />,
    },
    {
        kind: 'view',
        label: 'View',
        description: 'Embedded list / table / kanban',
        icon: 'table_chart',
        empty: () => ({ view: { viewReference: '' } }),
        renderSettings: (el, update) =>
            el.view ? <ViewElementSettings value={el.view} onChange={(next) => update({ view: next })} /> : null,
        placeholder: 'View — pick a view',
        isConfigured: (el) => !!el.view?.viewReference,
        renderCanvas: (el) => <LayoutView view={el.view!} />,
    },
    {
        kind: 'timeline',
        label: 'Timeline',
        description: 'Activity feed (versions, comments, plug-ins)',
        icon: 'timeline',
        empty: () => ({ timeline: { timelineReference: '' } }),
        renderSettings: (el, update) =>
            el.timeline ? <TimelineElementSettings value={el.timeline} onChange={(next) => update({ timeline: next })} /> : null,
        placeholder: 'Timeline — pick a timeline',
        isConfigured: (el) => !!el.timeline?.timelineReference,
        // The designer has no content record, so a live feed can't render — show a
        // labelled card identifying the chosen timeline instead.
        renderCanvas: (el) => <TimelineCanvasPreview reference={el.timeline!.timelineReference} />,
    },
    {
        kind: 'badge',
        label: 'Badge',
        description: 'Compact status pill (text + color + icon)',
        icon: 'label',
        empty: () => ({ badge: { text: '' } }),
        renderSettings: (el, update) =>
            el.badge ? <BadgeElementSettings value={el.badge} onChange={(next) => update({ badge: next })} /> : null,
        placeholder: 'Badge — set text',
        isConfigured: (el) => !!el.badge?.text,
        renderCanvas: (el) => <LayoutBadge badge={el.badge!} />,
    },
    {
        kind: 'message',
        label: 'Message',
        description: 'Alert block with a severity (error / warning / success / info)',
        icon: 'announcement',
        empty: () => ({ message: { severity: 'info', body: '' } }),
        renderSettings: (el, update) =>
            el.message ? <MessageElementSettings value={el.message} onChange={(next) => update({ message: next })} /> : null,
        placeholder: 'Message — set body',
        isConfigured: (el) => !!el.message?.body,
        renderCanvas: (el) => <LayoutMessage message={el.message!} />,
    },
    {
        kind: 'versions',
        label: 'Versions',
        description: "The record's version history (with previous-file download)",
        icon: 'history',
        empty: () => ({ versions: { title: '' } }),
        renderSettings: (el, update) =>
            el.versions ? <TitleElementSettings heading="Versions Element" value={el.versions} onChange={(next) => update({ versions: next })} /> : null,
        placeholder: 'Versions — history of this record',
        // No required config — always renderable against a record.
        isConfigured: (el) => !!el.versions,
        // The designer has no content record, so a live list can't render —
        // show a labelled card instead.
        renderCanvas: (el) => <ElementCanvasCard icon="history" label={el.versions?.title || 'Versions'} kind="versions" />,
    },
    {
        kind: 'usages',
        label: 'Used in',
        description: 'Every record that references this record',
        icon: 'account_tree',
        empty: () => ({ usages: { title: '' } }),
        renderSettings: (el, update) =>
            el.usages ? <TitleElementSettings heading="Used-in Element" value={el.usages} onChange={(next) => update({ usages: next })} /> : null,
        placeholder: 'Used in — references to this record',
        isConfigured: (el) => !!el.usages,
        renderCanvas: (el) => <ElementCanvasCard icon="account_tree" label={el.usages?.title || 'Used in'} kind="usages" />,
    },
    {
        kind: 'workflowActions',
        label: 'Workflow actions',
        description: "The workflows a person can start for this record (the menu triggers of its entity)",
        icon: 'bolt',
        // Without settings it lists every workflow as buttons; the settings narrow and restyle it.
        empty: () => ({ workflowActions: {} }),
        renderSettings: (el, update) =>
            el.workflowActions ? <WorkflowActionsElementSettings value={el.workflowActions} onChange={(next) => update({ workflowActions: next })} /> : null,
        placeholder: 'Workflow actions — workflows of this record',
        isConfigured: (el) => !!el.workflowActions,
        // The designer has no content record, so the live list can't render.
        renderCanvas: (el) => <ElementCanvasCard icon="bolt" label={el.workflowActions?.title || 'Workflow actions'} kind="workflowActions" />,
    },
    {
        kind: 'fieldset',
        label: 'Card',
        description: 'A card that holds fields and elements',
        icon: 'view_agenda',
        empty: () => ({ fieldset: { label: 'Card', variant: 'card' } }),
        renderSettings: (el, update) =>
            el.fieldset ? <FieldsetElementSettings value={el.fieldset} onChange={(next) => update({ fieldset: next })} /> : null,
        placeholder: 'Card — drop elements into it',
        isConfigured: (el) => !!el.fieldset,
        // The card's chip; its content shows as the drop zone below it.
        renderCanvas: (el) => <ElementCanvasCard icon="view_agenda" label={el.fieldset?.label || 'Card'} kind="card" />,
    },
    {
        kind: 'tabs',
        label: 'Tabs',
        description: 'Tabs that hold fields and elements, one place per tab',
        icon: 'tab',
        empty: () => ({ tabs: { tabs: [{ id: 'tab-1', label: 'Tab 1' }, { id: 'tab-2', label: 'Tab 2' }] } }),
        renderSettings: (el, update) =>
            el.tabs ? <TabsElementSettings value={el.tabs} onChange={(next) => update({ tabs: next })} /> : null,
        placeholder: 'Tabs — drop elements into a tab',
        isConfigured: (el) => !!el.tabs,
        // The tabs' chip; each tab shows as a named drop zone below it.
        renderCanvas: (el) => <ElementCanvasCard icon="tab" label={el.tabs?.label || 'Tabs'} kind="tabs" />,
    },
];

/** Labelled placeholder card for element kinds that need a live content record
 *  (versions / usages / workflow actions) — the designer canvas has none, so render a static
 *  identifier instead of the live feed. */
function ElementCanvasCard({ icon, label, kind }: { icon: string; label: string; kind: string }) {
    return (
        <div className={styles.canvasCard}>
            <Icon name={icon} size="md" className={styles.canvasIcon} />
            <Text className={u.grow} variant="body2" color="primary">{label}</Text>
            <Text variant="caption" color="disabled">{kind}</Text>
        </div>
    );
}

/** Canvas preview for a placed timeline element — a labelled card (no live feed,
 *  the designer has no parent record). Resolves the timeline's label for clarity. */
function TimelineCanvasPreview({ reference }: { reference: ITimeline['_hid'] }) {
    const hid = getHid(reference);
    const { data: timeline } = useConfiguration<ITimeline>(isHidOrTempId(hid) ? `/timelines/${hid}` : undefined);
    return (
        <div className={styles.canvasCard}>
            <Icon name="timeline" size="md" className={styles.canvasIcon} />
            <Text className={u.grow} variant="body2" color="primary">
                {timeline?.label || timeline?.name || 'Timeline'}
            </Text>
            <Text variant="caption" color="disabled">timeline</Text>
        </div>
    );
}

/** True for a standalone element kind (used by the designer drop handlers, where
 *  the drag payload field is loosely typed). */
export function isStandaloneKind(kind?: unknown): kind is StandaloneKind {
    return typeof kind === 'string' && STANDALONE_ELEMENTS.some((e) => e.kind === kind);
}

/** Build the empty element block for a standalone kind. */
export function emptyStandaloneElement(kind: StandaloneKind): ILayoutSlotElement {
    const def = STANDALONE_ELEMENTS.find((e) => e.kind === kind);
    if (!def) throw new Error(`Unknown standalone element kind: ${kind}`);
    return def.empty();
}

/** Right-sidebar settings for a placed element, or null if not a standalone kind. */
export function renderStandaloneSettings(
    element: ILayoutSlotElement,
    update: (next: ILayoutSlotElement) => void,
): React.ReactNode | null {
    for (const def of STANDALONE_ELEMENTS) {
        const node = def.renderSettings(element, update);
        if (node) return node;
    }
    return null;
}

/** The palette section listing every standalone element as a draggable. Shared
 *  by the form / display / dashboard element palettes. */
export function StandaloneElementPalette() {
    return (
        <div>
            <Text className={`${u.px05} ${u.pt15} ${u.block}`} variant="overline">
                Layout Elements
            </Text>
            {STANDALONE_ELEMENTS.map((e) => (
                <LayoutElementDraggable key={e.kind} kind={e.kind} label={e.label} description={e.description} icon={e.icon} />
            ))}
        </div>
    );
}
