import type { HerpId, ILayoutConfiguration, ILayoutSlotMapping, LayoutField, LayoutSlotElementVariantKey } from 'herp-types';
import React from 'react';
import LayoutRegion from './LayoutRegion';
import LayoutEmbedded from '../layout/LayoutEmbedded';
import LayoutText from './LayoutText';
import LayoutDisplay from './LayoutDisplay';
import LayoutView from './LayoutView';
import LayoutBadge from './LayoutBadge';
import LayoutMessage from './LayoutMessage';
import LayoutTimeline from '../timeline/LayoutTimeline';
import LayoutVersions from '../versions/LayoutVersions';
import LayoutUsages from '../usages/LayoutUsages';
import { getHid } from '../../utils/helper';
import { getSlotElementKind } from './elementUtils';
import HtmlComment from '../../utils/HtmlComment';
import { useLayoutVisibility, LayoutVisibilityProvider, type LayoutVisibilityApi } from './LayoutVisibility';

/** A pre-rendered field component the host (`FieldsLayer`,
 *  `DisplayFieldsLayer`) hands down to the layout dispatcher. NOT to be
 *  confused with `ILayoutElement` in herp-types — that union describes the
 *  layout's structural block elements (`{ slot }`, `{ heading }`, …). */
export interface ILayoutHostElement {
    hid: HerpId;
    key?: string;
    component: React.ReactElement;
}

type Props = {
    elements: Array<ILayoutHostElement>;
    configuration: LayoutField;
    /** Code-only slot overrides: render a host-supplied node into a named
     *  slot, bypassing the persisted element config. Keyed by `slotId`; a
     *  slot present here wins over any config element for the same id. Used
     *  for live/synthetic content a Display can't express (e.g. an app
     *  health probe) — the layout just declares an empty `{ slot: { id } }`. */
    slotOverrides?: Record<string, React.ReactNode>;
};

/** Context every slot-element renderer receives. `slot` carries the full
 *  mapping (variant payload + `widget` override); `hostElements` is the
 *  rendered field-component list the host built — only the `field`
 *  renderer needs to look up by hid here. */
type RendererCtx = {
    slot: ILayoutSlotMapping;
    hostElements: Array<ILayoutHostElement>;
};

/** Renderer signature: return the rendered node (will be keyed by the caller)
 *  or `undefined` to drop the slot silently. */
type ElementRenderer = (ctx: RendererCtx) => React.ReactNode | undefined;

/**
 * Single dispatch point for all slot variants. Adding a new Block variant =
 * adding a herp-types `ILayoutSlotElement` entry + one renderer here. The
 * map is keyed by `LayoutSlotElementVariantKey`, so a missing entry is a
 * compile-time error once the union grows.
 */
const LAYOUT_ELEMENT_RENDERERS: Record<LayoutSlotElementVariantKey, ElementRenderer> = {
    field: ({ slot, hostElements }) => {
        const fieldHid = slot.element.field?.fieldReference;
        const fieldHidStr = typeof fieldHid === 'string'
            ? fieldHid
            : fieldHid ? getHid(fieldHid) : '';
        if (!fieldHidStr) return undefined;
        // Match against the host's pre-rendered field components by hid.
        // Without a match (field present on the form but not surfaced into
        // the renderer's element list) the slot drops silently — same as
        // the legacy behaviour.
        const match = hostElements.find((el) => getHid(el.hid) === fieldHidStr);
        if (!match) return undefined;
        let component = match.component;
        // Per-placement widget override.
        if (slot.widget) {
            component = { ...component, props: { ...component.props, widget: { ...slot.widget } } };
        }
        // Per-placement field-design override — merge into the display config so
        // FieldDisplay's design cascade picks it up. Display fields only; form
        // inputs carry no `display` and ignore it.
        if (slot.fieldDesign) {
            const prevDisplay = (component.props as { display?: object }).display ?? {};
            component = { ...component, props: { ...component.props, display: { ...prevDisplay, fieldDesign: slot.fieldDesign } } };
        }
        return component;
    },
    embeddedLayout: ({ slot }) => {
        const ref = slot.element.embeddedLayout?.embeddedReference;
        const hid = typeof ref === 'string' ? ref : ref ? getHid(ref) : '';
        if (!hid) return undefined;
        return <LayoutEmbedded configurationId={hid} />;
    },
    text: ({ slot }) => {
        const text = slot.element.text;
        if (!text) return undefined;
        return <LayoutText text={text} />;
    },
    display: ({ slot }) => {
        const display = slot.element.display;
        if (!display) return undefined;
        return <LayoutDisplay display={display} />;
    },
    view: ({ slot }) => {
        const view = slot.element.view;
        if (!view) return undefined;
        return <LayoutView view={view} />;
    },
    timeline: ({ slot }) => {
        const timeline = slot.element.timeline;
        if (!timeline) return undefined;
        const hid = getHid(timeline.timelineReference);
        if (!hid) return undefined;
        return <LayoutTimeline configurationId={hid} />;
    },
    badge: ({ slot }) => {
        const badge = slot.element.badge;
        if (!badge) return undefined;
        return <LayoutBadge badge={badge} />;
    },
    message: ({ slot }) => {
        const message = slot.element.message;
        if (!message) return undefined;
        return <LayoutMessage message={message} />;
    },
    versions: ({ slot }) => {
        const versions = slot.element.versions;
        if (!versions) return undefined;
        return <LayoutVersions title={versions.title} />;
    },
    usages: ({ slot }) => {
        const usages = slot.element.usages;
        if (!usages) return undefined;
        return <LayoutUsages title={usages.title} />;
    },
};

/** Resolve slot elements: map slotId → component(s). Walks the layout's
 *  slot list and dispatches each `slot.element` to its variant renderer. */
function buildSlotMap(
    hostElements: Array<ILayoutHostElement>,
    config: ILayoutConfiguration,
    visibility: LayoutVisibilityApi,
): Map<string, React.ReactNode> {
    const slotNodes = new Map<string, React.ReactNode[]>();

    for (let i = 0; i < config.slots.length; i++) {
        const slot = config.slots[i];
        const kind = getSlotElementKind(slot.element);
        if (!kind) continue;
        // Per-placement inline visibility — drop the placement when its
        // condition is false. (Structural / slot-level gating happens in
        // LayoutElement via the visibility context.)
        if (!visibility.isConditionVisible(slot.condition ?? undefined)) continue;
        const renderer = LAYOUT_ELEMENT_RENDERERS[kind];
        const node = renderer({ slot, hostElements });
        if (!node) continue;
        const keyed = <React.Fragment key={`${slot.slotId}-${i}`}>{node}</React.Fragment>;
        const arr = slotNodes.get(slot.slotId) ?? [];
        arr.push(keyed);
        slotNodes.set(slot.slotId, arr);
    }

    const result = new Map<string, React.ReactNode>();
    for (const [slotId, nodes] of slotNodes) {
        result.set(slotId, <>{nodes}</>);
    }
    return result;
}

export default function Layout({ elements, configuration, slotOverrides }: Props) {
    // Hook must run unconditionally (before the no-config early return). It
    // tolerates an undefined config (→ everything visible).
    const config = configuration?.[0];
    const visibility = useLayoutVisibility(config);

    if (!configuration || configuration.length === 0 || !config) {
        return <>
            <HtmlComment text="LAYOUT: no-configuration (raw elements)" />
            {elements.map((el) => (
                <React.Fragment key={el.key}>{el.component}</React.Fragment>
            ))}
        </>;
    }

    // After the `for`-removal each form/display carries exactly one layouts
    // entry; the renderer doesn't need to pick among siblings anymore.
    const root = config.layout.root;
    const slotMap = buildSlotMap(elements, config, visibility);
    // Code-supplied slot overrides win over the config element for the same id.
    if (slotOverrides) {
        for (const [slotId, node] of Object.entries(slotOverrides)) {
            slotMap.set(slotId, node);
        }
    }

    return <LayoutVisibilityProvider value={visibility}>
        <HtmlComment text={`LAYOUT: ${config.slots.length} slot(s)`} />
        <LayoutRegion region={root} slotMap={slotMap} />
    </LayoutVisibilityProvider>;
}
