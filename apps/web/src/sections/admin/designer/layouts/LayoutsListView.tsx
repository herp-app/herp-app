import type { ILayoutRegion } from 'herp-types';
import { Button, Icon, Text } from "herp-ui";
import { useMemo } from 'react';
import Section from '../../../../ui/section/Section';
import SectionHeader from '../../../../ui/section/SectionHeader';
import SectionContent from '../../../../ui/section/SectionContent';
import useConfiguration from '../../../../utils/useConfiguration';
import LoadingConfiguration from '../../../../ui/loadingIndicators/LoadingConfiguration';
import MenuAction from '../../../../components/menus/MenuAction';
import { getAdminMenu } from '../../adminMenuItems';
import T from '../../../../components/translation/Translation';
import list from '../_shared/list/DesignerCardList.module.css';
import mini from './MiniRegion.module.css';

/**
 * @file Admin list of the layouts: a card per layout with a mini preview of its structure
 * (regions, tabs, fieldsets, wrappers, page areas, headings, slots); system layouts are locked.
 * Built on herp-ui (handover 10.10): the cards are native buttons inside the edit menu action.
 */

const SYSTEM_BUNDLE = 'Bundle.60225c7f7b6d3248e45a5f00';

interface ILayoutSummary {
    _hid: string;
    name: string;
    label: string;
    bundle: string;
    template?: boolean;
    root: ILayoutRegion;
    [key: string]: unknown;
}

// ── Mini Preview ─────────────────────────────────────────────────────

export function MiniRegion({ region, depth = 0 }: { region: ILayoutRegion; depth?: number }) {
    if (depth > 3) return null;

    const isGrid = region.layout === 'grid' && region.columns && region.columns.length > 0;

    return (
        <div className={mini.region}>
            {isGrid ? (
                <div
                    className={mini.grid}
                    style={{ gridTemplateColumns: region.columns!.map(c => `${c.span}fr`).join(' ') }}
                >
                    {region.elements.map((element, idx) => (
                        <MiniElement key={idx} element={element} depth={depth} />
                    ))}
                </div>
            ) : (
                <div className={mini.stack}>
                    {region.elements.map((element, idx) => (
                        <MiniElement key={idx} element={element} depth={depth} />
                    ))}
                </div>
            )}
        </div>
    );
}

function MiniElement({ element, depth }: { element: any; depth: number }) {
    const key = Object.keys(element).find(k => k !== '_hid')!;
    const data = element[key];

    if (key === 'region') {
        return <MiniRegion region={data} depth={depth + 1} />;
    }
    if (key === 'tabs') {
        return (
            <div className={mini.column}>
                <div className={mini.tabRow}>
                    {data.props.tabs.map((tab: any) => (
                        <div key={tab.id} className={mini.tab}>
                            {tab.label}
                        </div>
                    ))}
                </div>
                {data.props.tabs[0]?.region && (
                    <MiniRegion region={data.props.tabs[0].region} depth={depth + 1} />
                )}
            </div>
        );
    }
    if (key === 'collapse' || key === 'fieldset' || key === 'wrapper' || key === 'fixToTop' || key === 'pageArea') {
        const caption = key === 'pageArea'
            ? `Page area · ${data.props?.area ?? ''}`
            : data.props?.title ?? data.props?.label ?? key;
        return (
            <div className={mini.column}>
                <div className={mini.caption}>
                    {caption}
                </div>
                {data.props?.region && (
                    <MiniRegion region={data.props.region} depth={depth + 1} />
                )}
            </div>
        );
    }
    if (key === 'heading') {
        return (
            <div className={mini.heading}>
                {data.props?.text}
            </div>
        );
    }
    // slot + fallback
    return <div className={mini.slot} />;
}

// ── Layout Card ──────────────────────────────────────────────────────

function LayoutCard({ layout, locked }: { layout: ILayoutSummary; locked?: boolean }) {
    const editMenu = getAdminMenu('layoutDesigner');

    const card = (
        <button
            type="button"
            className={list.card}
            data-locked={locked ? '' : undefined}
            disabled={locked}
        >
            {locked && <Icon name="lock" size="md" className={list.lock} />}
            {/* Mini preview */}
            <div className={list.preview}>
                <MiniRegion region={layout.root} />
            </div>
            {/* Info */}
            <Text variant="subtitle1" noWrap>
                {layout.label}
            </Text>
            <Text variant="body2" noWrap color="muted">
                {layout.name}
            </Text>
        </button>
    );

    if (locked) {
        return card;
    }

    return (
        <MenuAction menu={editMenu} item={layout}>
            {card}
        </MenuAction>
    );
}

// ── Main Card View ───────────────────────────────────────────────────

export default function LayoutsListView() {
    const { data: layouts } = useConfiguration<ILayoutSummary[]>('/layouts');
    const { templates, regularLayouts } = useMemo(() => {
        if (!layouts) return { templates: [], regularLayouts: [] };
        return {
            templates: layouts.filter(l => l.template),
            regularLayouts: layouts.filter(l => !l.template),
        };
    }, [layouts]);

    if (!layouts) {
        return <LoadingConfiguration />;
    }

    return (
        <Section>
            <SectionHeader
                title="Layouts"
                actions={
                    <MenuAction menu={getAdminMenu('layoutAddTemplate')}>
                        <Button size="small" startIcon={<Icon name="add" size="md" />}>
                            <T>Add Template</T>
                        </Button>
                    </MenuAction>
                }
            />
            <SectionContent>
                {/* Templates section */}
                <div className={list.group}>
                    <Text className={list.groupTitle} variant="h6">
                        <T>Templates</T>
                    </Text>
                    {templates.length === 0 ? (
                        <div className={list.empty}>
                            <T>No templates yet.</T>
                        </div>
                    ) : (
                        <div className={list.grid}>
                            {templates.map(layout => (
                                <LayoutCard
                                    key={layout._hid}
                                    layout={layout}
                                    locked={layout.bundle === SYSTEM_BUNDLE}
                                />
                            ))}
                        </div>
                    )}
                </div>

                {/* Regular layouts section */}
                <div>
                    <Text className={list.groupTitle} variant="h6">
                        <T>Layouts</T>
                    </Text>
                    {regularLayouts.length === 0 ? (
                        <div className={list.empty}>
                            <T>No layouts found.</T>
                        </div>
                    ) : (
                        <div className={list.grid}>
                            {regularLayouts.map(layout => (
                                <LayoutCard key={layout._hid} layout={layout} />
                            ))}
                        </div>
                    )}
                </div>
            </SectionContent>
        </Section>
    );
}
