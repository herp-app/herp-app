import type { IMenu, IPersona } from 'herp-types';
import {
    Box,
    Button,
    Dialog,
    DialogActions,
    DialogContent,
    DialogTitle,
    IconButton,
    InputAdornment,
    List,
    ListItemButton,
    ListItemText,
    TextField,
    Tooltip,
    Typography,
} from '@mui/material';
import CloseIcon from '@mui/icons-material/Close';
import SearchIcon from '@mui/icons-material/Search';
import ExpandMoreIcon from '@mui/icons-material/ExpandMore';
import ChevronRightIcon from '@mui/icons-material/ChevronRight';
import VisibilityIcon from '@mui/icons-material/Visibility';
import VisibilityOffIcon from '@mui/icons-material/VisibilityOff';
import AddIcon from '@mui/icons-material/Add';
import { useEffect, useMemo, useState } from 'react';
import useConfiguration from '../../utils/useConfiguration';
import Icon from '../../ui/Icon';
import LoadingConfiguration from '../../ui/loadingIndicators/LoadingConfiguration';
import T, { useT } from '../translation/Translation';
import { getMenuTree, type IMenuTreeNode } from '../../sections/admin/designer/menus/menuTreeUtils';
import MenuQuickCreate from '../../sections/admin/designer/menus/MenuQuickCreate';

/**
 * Reusable modal menu picker. Browses all personas' menu trees and lets the
 * user pick exactly one menu by clicking through the tree. Used by
 * `MenuQuickCreate` (parent picker), the Menu Link Pill, and as a generic
 * widget for `reference: { type: 'Menu' }` fields.
 *
 * Tree-building logic is shared with `MenuDesignerTree` via
 * `menuTreeUtils.getMenuTree`. Loads `/menus` + `/personas` once via
 * `useConfiguration`.
 *
 * **Default filtering** — both can be overridden via props:
 *   - Menus with `hiddenInLeftSidebar: true` (typically edit/create
 *     *action* items paired with a parent listing) are hidden. Actions
 *     can theoretically have children but aren't planned as branching
 *     nodes; surfacing them as picker targets only invites confusion.
 *   - The "admin" persona is excluded entirely. Admin tree entries
 *     aren't valid menu-link targets for the user-facing flow.
 */
/**
 * Inline-create configuration. When set on the chooser, a "Create
 * action" footer button mounts a `MenuQuickCreate` dialog with these
 * defaults — the usual flow when the user is wiring an action menu
 * to a resource but doesn't have a matching menu yet.
 *
 * On successful create, the new menu's hid is auto-staged so the
 * user only needs to click Apply (or the chooser closes itself
 * when `autoApplyOnCreate` is true).
 */
export interface MenuChooserCreateConfig {
    /** Pre-bound link target — what the new menu's action points at. */
    linkHid: string;
    /** Which action arm the link goes into. Defaults to `'link'`. */
    actionKind?: 'link' | 'edit' | 'display';
    /** Bundle for the new menu — typically the source resource's bundle. */
    bundle: string;
    /** Label suggestion (e.g. the source resource's label). */
    suggestedLabel?: string;
    /** Icon suggestion. */
    suggestedIcon?: string;
    /**
     * Sensible default for action menus. `true` keeps the new menu
     * out of the navigation sidebar — almost always what you want
     * when adding a Create / Edit / Delete-style action.
     */
    defaultHiddenInLeftSidebar?: boolean;
    /**
     * When true, after `MenuQuickCreate` finishes the chooser
     * applies the new menu and closes immediately — saves a click
     * since the user already committed to the new menu by going
     * through the create flow.
     */
    autoApplyOnCreate?: boolean;
    /**
     * When set, MenuQuickCreate skips its parent picker and creates the
     * new menu as a child of this hid. Used by the View Designer so all
     * actions auto-attach under the view's menu (breadcrumb stays sane).
     */
    lockedParent?: string;
}

export interface MenuChooserProps {
    open: boolean;
    onClose: () => void;
    /** The hid the chooser opens with selected. */
    value?: string;
    /** Called when the user clicks Apply with the picked menu. */
    onSelect: (menuHid: string) => void;
    /** Title shown in the dialog header. */
    title?: string;
    /** Extra per-menu filter on top of the defaults (hidden + admin). */
    filter?: (menu: IMenu) => boolean;
    /** Show menus with `hiddenInLeftSidebar: true`. Defaults to false. */
    includeHidden?: boolean;
    /** Show the admin persona's tree. Defaults to false. */
    includeAdmin?: boolean;
    /** When set, renders a "Create action" footer button that opens
     *  `MenuQuickCreate` pre-filled from this config. */
    createConfig?: MenuChooserCreateConfig;
}

export default function MenuChooser({
    open, onClose, value, onSelect, title, filter,
    includeHidden = false, includeAdmin = false,
    createConfig,
}: MenuChooserProps) {
    const t = useT();
    const { data: menus } = useConfiguration<IMenu[]>(open ? '/menus' : undefined);
    const { data: personas } = useConfiguration<IPersona[]>(open ? '/personas' : undefined);
    const [search, setSearch] = useState('');
    const [staged, setStaged] = useState<string | undefined>(value);
    // Local toggle for hidden / action menus. Initialised from the
    // `includeHidden` prop so a host that opens the chooser with
    // actions visible by default still gets that — the user just
    // controls it from inside the modal afterwards.
    const [showActions, setShowActions] = useState(includeHidden);
    const [createOpen, setCreateOpen] = useState(false);

    // Re-stage + reset visibility toggle when the modal (re)opens or the
    // controlled value/prop changes.
    useEffect(() => { setStaged(value); }, [value, open]);
    useEffect(() => { setShowActions(includeHidden); }, [includeHidden, open]);
    useEffect(() => { if (!open) setCreateOpen(false); }, [open]);

    const filteredMenus = useMemo(() => {
        if (!menus) return [];
        return menus.filter((m) => {
            if (!showActions && m.hiddenInLeftSidebar) return false;
            if (filter && !filter(m)) return false;
            return true;
        });
    }, [menus, filter, showActions]);

    // Build one tree per persona (rooted at `persona.primaryMenu`).
    // The admin persona is excluded by default — see the component header.
    const treesByPersona = useMemo(() => {
        if (!personas) return [];
        return personas
            .slice()
            .filter(p => includeAdmin || p.name !== 'admin')
            .sort((a, b) => (a.weight ?? 0) - (b.weight ?? 0))
            .map(persona => ({
                persona,
                tree: getMenuTree(filteredMenus, persona.primaryMenu.toString(), true),
            }))
            .filter(entry => entry.tree.length > 0);
    }, [personas, filteredMenus, includeAdmin]);

    const searchLower = search.toLowerCase().trim();
    const matches = (menu: IMenu): boolean => {
        if (!searchLower) return true;
        return (menu.label ?? '').toLowerCase().includes(searchLower)
            || (menu.name ?? '').toLowerCase().includes(searchLower);
    };

    // When searching, expand all branches so matches are visible.
    const isSearching = !!searchLower;

    const handleApply = () => {
        if (staged) {
            onSelect(staged);
            onClose();
        }
    };

    const loading = !menus || !personas;

    return (
        <Dialog open={open} onClose={onClose} maxWidth="sm" fullWidth>
            <DialogTitle sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                {title ?? t('Pick menu')}
                <IconButton size="small" onClick={onClose}>
                    <CloseIcon />
                </IconButton>
            </DialogTitle>
            <DialogContent dividers sx={{ p: 0, display: 'flex', flexDirection: 'column', height: 480 }}>
                <Box sx={{ p: 1, borderBottom: 1, borderColor: 'divider', display: 'flex', alignItems: 'center', gap: 0.5 }}>
                    <TextField
                        size="small"
                        fullWidth
                        placeholder={t('Search menus…')}
                        value={search}
                        onChange={(e) => setSearch(e.target.value)}
                        InputProps={{
                            startAdornment: (
                                <InputAdornment position="start">
                                    <SearchIcon sx={{ fontSize: 16, color: 'text.disabled' }} />
                                </InputAdornment>
                            ),
                        }}
                        autoFocus
                    />
                    {/* Toggle visibility of `hiddenInLeftSidebar` menus —
                        usually edit/create actions paired with a parent
                        listing. Hidden by default so the picker stays
                        focussed on navigation targets; users with a
                        more specialised pick can opt in. */}
                    <Tooltip title={showActions ? t('Hide actions') : t('Show actions')}>
                        <IconButton
                            size="small"
                            onClick={() => setShowActions((v) => !v)}
                            color={showActions ? 'primary' : 'default'}
                        >
                            {showActions ? <VisibilityIcon fontSize="small" /> : <VisibilityOffIcon fontSize="small" />}
                        </IconButton>
                    </Tooltip>
                </Box>
                <Box sx={{ flexGrow: 1, overflow: 'auto' }}>
                    {loading && <LoadingConfiguration />}
                    {!loading && treesByPersona.length === 0 && (
                        <Typography variant="body2" color="text.secondary" sx={{ p: 2 }}>
                            {t('No menus available.')}
                        </Typography>
                    )}
                    {treesByPersona.map(({ persona, tree }) => (
                        <PersonaSection
                            key={persona._hid.toString()}
                            persona={persona}
                            tree={tree}
                            staged={staged}
                            onPick={setStaged}
                            matches={matches}
                            forceExpanded={isSearching}
                        />
                    ))}
                </Box>
            </DialogContent>
            <DialogActions>
                {createConfig && (
                    <Button
                        startIcon={<AddIcon />}
                        onClick={() => setCreateOpen(true)}
                        sx={{ mr: 'auto' }}
                    >
                        {t('Create action')}
                    </Button>
                )}
                <Button onClick={onClose}>{t('Cancel')}</Button>
                <Button onClick={handleApply} variant="contained" disabled={!staged}>
                    {t('Apply')}
                </Button>
            </DialogActions>
            {createConfig && (
                <MenuQuickCreate
                    open={createOpen}
                    onClose={() => setCreateOpen(false)}
                    linkHid={createConfig.linkHid}
                    actionKind={createConfig.actionKind}
                    bundle={createConfig.bundle}
                    suggestedLabel={createConfig.suggestedLabel}
                    suggestedIcon={createConfig.suggestedIcon}
                    defaultHiddenInLeftSidebar={createConfig.defaultHiddenInLeftSidebar ?? true}
                    lockedParent={createConfig.lockedParent}
                    onCreated={(newHid) => {
                        // QuickCreate already invalidates `/menus`, so
                        // the chooser's `useConfiguration` will refetch
                        // and the new entry shows up in the tree on the
                        // next render. Stage the new hid so the user
                        // doesn't have to find it in the freshly-updated
                        // tree — and optionally auto-apply.
                        setStaged(newHid);
                        if (createConfig.autoApplyOnCreate) {
                            onSelect(newHid);
                            onClose();
                        }
                    }}
                />
            )}
        </Dialog>
    );
}

function PersonaSection({
    persona, tree, staged, onPick, matches, forceExpanded,
}: {
    persona: IPersona;
    tree: IMenuTreeNode[];
    staged: string | undefined;
    onPick: (hid: string) => void;
    matches: (menu: IMenu) => boolean;
    forceExpanded: boolean;
}) {
    return (
        <Box sx={{ borderBottom: 1, borderColor: 'divider' }}>
            <Box
                sx={{
                    display: 'flex', alignItems: 'center', gap: 1,
                    px: 1.5, py: 0.5,
                    bgcolor: 'background.default',
                    borderBottom: 1, borderColor: 'divider',
                    '& .MuiIcon-root': { fontSize: 16, color: persona.color },
                }}
            >
                {persona.icon && <Icon>{persona.icon}</Icon>}
                <Typography variant="caption" sx={{ fontWeight: 600 }}>
                    <T>{persona.label}</T>
                </Typography>
            </Box>
            <List dense disablePadding>
                {tree.map((node) => (
                    <TreeRow
                        key={node.menu._hid.toString()}
                        node={node}
                        depth={0}
                        staged={staged}
                        onPick={onPick}
                        matches={matches}
                        forceExpanded={forceExpanded}
                    />
                ))}
            </List>
        </Box>
    );
}

function TreeRow({
    node, depth, staged, onPick, matches, forceExpanded,
}: {
    node: IMenuTreeNode;
    depth: number;
    staged: string | undefined;
    onPick: (hid: string) => void;
    matches: (menu: IMenu) => boolean;
    forceExpanded: boolean;
}) {
    const [expanded, setExpanded] = useState(true);
    const open = forceExpanded || expanded;
    const hid = node.menu._hid.toString();
    const isSelf = matches(node.menu);
    // Pull children up to keep the search match visible. A node is shown
    // when it matches or any descendant matches.
    const hasMatchingDescendant = (n: IMenuTreeNode): boolean => {
        if (matches(n.menu)) return true;
        return n.children.some(hasMatchingDescendant);
    };
    if (!isSelf && !node.children.some(hasMatchingDescendant)) return null;

    return (
        <>
            <ListItemButton
                selected={staged === hid}
                onClick={() => onPick(hid)}
                sx={{ pl: 1.5 + depth * 2 }}
            >
                {node.children.length > 0 && (
                    <IconButton
                        size="small"
                        onClick={(e) => { e.stopPropagation(); setExpanded(v => !v); }}
                        sx={{ p: 0.25, mr: 0.5 }}
                    >
                        {open ? <ExpandMoreIcon sx={{ fontSize: 14 }} /> : <ChevronRightIcon sx={{ fontSize: 14 }} />}
                    </IconButton>
                )}
                {node.menu.icon && (
                    <Box sx={{ mr: 0.5, '& .MuiIcon-root': { fontSize: 16, color: 'text.secondary' } }}>
                        <Icon>{node.menu.icon}</Icon>
                    </Box>
                )}
                <ListItemText
                    primary={<T>{node.menu.label}</T>}
                    secondary={node.menu.hiddenInLeftSidebar ? <T>hidden</T> : undefined}
                    primaryTypographyProps={{ variant: 'body2' }}
                    secondaryTypographyProps={{ variant: 'caption' }}
                />
            </ListItemButton>
            {open && node.children.map((child) => (
                <TreeRow
                    key={child.menu._hid.toString()}
                    node={child}
                    depth={depth + 1}
                    staged={staged}
                    onPick={onPick}
                    matches={matches}
                    forceExpanded={forceExpanded}
                />
            ))}
        </>
    );
}
