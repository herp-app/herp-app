import type { ILayoutRegion } from 'herp-types';
import { Button } from "herp-ui";
import { useMemo } from 'react';
import { Box, Card, CardActionArea, CardContent, Typography } from '@mui/material';
import LockIcon from '@mui/icons-material/Lock';
import AddIcon from '@mui/icons-material/Add';
import Section from '../../../../ui/section/Section';
import SectionHeader from '../../../../ui/section/SectionHeader';
import SectionContent from '../../../../ui/section/SectionContent';
import useConfiguration from '../../../../utils/useConfiguration';
import LoadingConfiguration from '../../../../ui/loadingIndicators/LoadingConfiguration';
import MenuAction from '../../../../components/menus/MenuAction';
import { getAdminMenu } from '../../adminMenuItems';
import T from '../../../../components/translation/Translation';

/**
 * @file Admin list of the layouts: a card per layout with a mini preview of its structure
 * (regions, tabs, fieldsets, wrappers, page areas, headings, slots); system layouts are locked.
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
        <Box sx={{
            minHeight: 14,
        }}>
            {isGrid ? (
                <Box sx={{
                    display: 'grid',
                    gridTemplateColumns: region.columns!.map(c => `${c.span}fr`).join(' '),
                    gap: '3px',
                }}>
                    {region.elements.map((element, idx) => (
                        <MiniElement key={idx} element={element} depth={depth} />
                    ))}
                </Box>
            ) : (
                <Box sx={{ display: 'flex', flexDirection: 'column', gap: '2px' }}>
                    {region.elements.map((element, idx) => (
                        <MiniElement key={idx} element={element} depth={depth} />
                    ))}
                </Box>
            )}
        </Box>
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
            <Box sx={{ display: 'flex', flexDirection: 'column', gap: '1px' }}>
                <Box sx={{ display: 'flex', gap: '1px' }}>
                    {data.props.tabs.map((tab: any) => (
                        <Box key={tab.id} sx={{
                            bgcolor: 'action.selected',
                            borderRadius: '2px 2px 0 0',
                            px: 0.25,
                            fontSize: '5px',
                            lineHeight: '8px',
                            whiteSpace: 'nowrap',
                        }}>
                            {tab.label}
                        </Box>
                    ))}
                </Box>
                {data.props.tabs[0]?.region && (
                    <MiniRegion region={data.props.tabs[0].region} depth={depth + 1} />
                )}
            </Box>
        );
    }
    if (key === 'collapse' || key === 'fieldset' || key === 'wrapper' || key === 'fixToTop' || key === 'pageArea') {
        const caption = key === 'pageArea'
            ? `Page area · ${data.props?.area ?? ''}`
            : data.props?.title ?? data.props?.label ?? key;
        return (
            <Box sx={{ display: 'flex', flexDirection: 'column', gap: '1px' }}>
                <Box sx={{ fontSize: '5px', lineHeight: '7px', color: 'text.secondary' }}>
                    {caption}
                </Box>
                {data.props?.region && (
                    <MiniRegion region={data.props.region} depth={depth + 1} />
                )}
            </Box>
        );
    }
    if (key === 'heading') {
        return (
            <Box sx={{ fontSize: '6px', fontWeight: 600, lineHeight: '8px', color: 'text.secondary' }}>
                {data.props?.text}
            </Box>
        );
    }
    // slot + fallback
    return (
        <Box sx={{
            bgcolor: 'action.hover',
            borderRadius: 0.25,
            height: 14,
            minWidth: 14,
        }} />
    );
}

// ── Layout Card ──────────────────────────────────────────────────────

function LayoutCard({ layout, locked }: { layout: ILayoutSummary; locked?: boolean }) {
    const editMenu = getAdminMenu('layoutDesigner');

    const card = (
        <Card variant="outlined" sx={{
            cursor: locked ? 'default' : 'pointer',
            '&:hover': locked ? {} : { borderColor: 'primary.main', boxShadow: 2 },
            transition: 'all 0.15s ease',
            height: '100%',
            position: 'relative',
            ...(locked ? { opacity: 0.7 } : {}),
        }}>
            {locked && (
                <Box sx={{ position: 'absolute', top: 8, right: 8, zIndex: 1 }}>
                    <LockIcon sx={{ fontSize: 18, color: 'text.secondary' }} />
                </Box>
            )}
            <CardActionArea sx={{ height: '100%' }} disabled={locked}>
                <CardContent sx={{ p: 2, '&:last-child': { pb: 2 }, height: '100%', display: 'flex', flexDirection: 'column' }}>
                    {/* Mini preview */}
                    <Box sx={{ p: 1, border: '1px solid', borderColor: 'divider', borderRadius: 1, bgcolor: 'background.default', mb: 2 }}>
                        <MiniRegion region={layout.root} />
                    </Box>
                    {/* Info */}
                    <Typography variant="subtitle1" noWrap sx={{ fontWeight: 600 }}>
                        {layout.label}
                    </Typography>
                    <Typography variant="body2" noWrap sx={{ color: 'text.secondary' }}>
                        {layout.name}
                    </Typography>
                </CardContent>
            </CardActionArea>
        </Card>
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
                subtitle="Manage layout templates"
                actions={
                    <MenuAction menu={getAdminMenu('layoutAddTemplate')}>
                        <Button size="small" startIcon={<AddIcon />}>
                            <T>Add Template</T>
                        </Button>
                    </MenuAction>
                }
            />
            <SectionContent>
                {/* Templates section */}
                <Box sx={{ mb: 4 }}>
                    <Typography variant="h6" sx={{ mb: 2 }}>
                        <T>Templates</T>
                    </Typography>
                    {templates.length === 0 ? (
                        <Box sx={{ p: 3, textAlign: 'center', color: 'text.secondary', border: '1px dashed', borderColor: 'divider', borderRadius: 1 }}>
                            <T>No templates yet.</T>
                        </Box>
                    ) : (
                        <Box sx={{
                            display: 'grid',
                            gridTemplateColumns: 'repeat(auto-fill, minmax(300px, 1fr))',
                            gap: 2,
                        }}>
                            {templates.map(layout => (
                                <LayoutCard
                                    key={layout._hid}
                                    layout={layout}
                                    locked={layout.bundle === SYSTEM_BUNDLE}
                                />
                            ))}
                        </Box>
                    )}
                </Box>

                {/* Regular layouts section */}
                <Box>
                    <Typography variant="h6" sx={{ mb: 2 }}>
                        <T>Layouts</T>
                    </Typography>
                    {regularLayouts.length === 0 ? (
                        <Box sx={{ p: 3, textAlign: 'center', color: 'text.secondary', border: '1px dashed', borderColor: 'divider', borderRadius: 1 }}>
                            <T>No layouts found.</T>
                        </Box>
                    ) : (
                        <Box sx={{
                            display: 'grid',
                            gridTemplateColumns: 'repeat(auto-fill, minmax(300px, 1fr))',
                            gap: 2,
                        }}>
                            {regularLayouts.map(layout => (
                                <LayoutCard key={layout._hid} layout={layout} />
                            ))}
                        </Box>
                    )}
                </Box>
            </SectionContent>
        </Section>
    );
}
