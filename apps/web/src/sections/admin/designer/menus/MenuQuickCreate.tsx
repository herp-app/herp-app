import type { IBundle, IListResponse, IMenu, IPersona, ISchema, IValues } from 'herp-types';
import { Button } from "herp-ui";
import { CONFIG_TYPES } from 'herp-types';
import {
    Box,
    FormControlLabel,
    ListSubheader,
    MenuItem,
    Radio,
    RadioGroup,
    TextField,
    Typography,
} from '@mui/material';
import ChevronRightIcon from '@mui/icons-material/ChevronRight';
import Axios from 'axios';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Config from '../../../../Config';
import { queryClient } from '../../../../Initializer';
import Form from '../../../../components/forms/Form';
import type { FormActionRef } from '../../../../components/forms/FormAction';
import MenuChooser from '../../../../components/menus/MenuChooser';
import { Modal } from '../../../../app/modal/Modal';
import useConfiguration from '../../../../utils/useConfiguration';
import { useT } from '../../../../components/translation/Translation';
import { getHid } from '../../../../utils/helper';
import { BUNDLE_LIST_PATH, unwrapList } from '../../../../utils/bundleDirectory';
import { QUIET_FORBIDDEN } from '../../../../utils/quietStatuses';
import btn from "../../../../ui/buttons/buttonLayout.module.css";

/**
 * @file `MenuQuickCreate`: compact form that creates one menu entry with a pre-bound link target.
 * Its target picker groups the targets under the bundle labels of the shared bundle list.
 */

const BUNDLE_SYSTEM = 'Bundle.60225c7f7b6d3248e45a5f00';

// The bundle picker's sticky widget persists the active bundle hid to
// localStorage under this key (systemFieldWidgets `storageKey: "bundle"` +
// FieldReferenceValueSticky's `herp:sticky:` prefix). The Target select
// surfaces that bundle's group first for fast access.
const ACTIVE_BUNDLE_STORAGE_KEY = 'herp:sticky:bundle';

/**
 * Compact form that creates a single menu entry with a pre-bound link
 * target. Used outside the MenuDesigner — typically as a post-save action
 * in `DesignerSaveModal` after a Dashboard / Form / Display / View is
 * created. No dependency on `MenuDesignerContext` or `useMenuDesignerSave`;
 * POSTs straight to `/menus` and invalidates the global `/menus` query so
 * any open MenuDesigner picks up the new entry on next refetch.
 *
 * The label / name / icon fields use the shared widget pipeline via an
 * inner `<Form>` so the machine-name widget auto-derives from the label
 * and the icon picker UI shows up. Parent picking stays outside the Form
 * because it uses `MenuChooser` rather than a regular input widget.
 */
export interface MenuQuickCreateProps {
    open: boolean;
    onClose: () => void;
    /** Pre-bound link target, e.g. "Dashboard.<hid>", "View.<hid>". */
    linkHid: string;
    /** Which action arm receives the link. Defaults to 'link'. */
    actionKind?: 'link' | 'edit' | 'display';
    /** Bundle the new menu belongs to (typically the source resource's bundle). */
    bundle: string;
    /** Suggested label, e.g. the source resource's label. */
    suggestedLabel?: string;
    /** Suggested icon hint, e.g. "dashboard". */
    suggestedIcon?: string;
    /**
     * Default value for the `hiddenInLeftSidebar` toggle. `true` is the
     * right pick for action menus (they don't appear in the navigation
     * sidebar) — used by the MenuChooser's "Create action" hook. Stays
     * editable in the form so the rare opposite case is still reachable.
     */
    defaultHiddenInLeftSidebar?: boolean;
    /**
     * When set, the parent menu is fixed to this hid and the picker is
     * hidden. Used by the View Designer to ensure action menus always
     * live as children of the view's own menu so the breadcrumb chain
     * stays clean.
     */
    lockedParent?: string;
    /**
     * When true, the dialog exposes an action-kind selector (link / edit
     * / display / delete) and a target picker so the user can wire the
     * new menu to a Form / Display / View / Dashboard other than the
     * one passed in via `linkHid`. Used for action menus under a view
     * — the view itself is rarely the action's target (typical targets:
     * a Form for edit, a delete action, etc.).
     *
     * When false (default), behaves as before: target + action-kind are
     * fixed to the props.
     */
    targetEditable?: boolean;
    /**
     * Entity hid for the `delete` action kind. The menu schema's
     * `action.delete` arm is a `referenceMultiple` to Entity (it
     * identifies which content type to delete), NOT a boolean — so a
     * delete action always needs an entity hid. The host (View
     * Designer) provides the view's entity hid here.
     */
    deleteEntityHid?: string;
    /**
     * When set, the dialog switches to **edit** mode: it pre-fills its
     * fields from this menu and submits via `PUT /menus/<hid>` instead
     * of `POST /menus`. Used by the View Designer's action lists to
     * let users rename / re-target an existing action menu without
     * leaving the sidebar.
     */
    editMenu?: IMenu;
    /**
     * When true, the dialog offers a "Create new / Use existing" mode
     * switch. In "Use existing" mode the user picks an already-defined menu
     * (via `MenuChooser`) instead of creating one — `onCreated` fires with
     * that menu's hid and no POST happens. Used by the form / display action
     * lists so a menu can be reused as a header action. Ignored in edit mode.
     */
    allowExisting?: boolean;
    /**
     * Forces "use existing" mode and removes the create option entirely — the
     * dialog becomes a pure picker for an already-defined menu. Used when there
     * is no parent menu to attach a freshly created action to (e.g. an embedded
     * sub-table view without its own nav menu): you can still reuse an existing
     * action, just not create one. Implies `allowExisting`. Ignored in edit mode.
     */
    existingOnly?: boolean;
    /** Called once the menu has been created (or an existing one picked).
     *  The hid is the real backend hid. */
    onCreated?: (menuHid: string) => void;
}

type ActionKind = 'link' | 'edit' | 'display' | 'delete';
type TargetType = 'form' | 'display' | 'view' | 'dashboard';
type TargetRow = Extract<(typeof CONFIG_TYPES)[number], { type: TargetType }>;
const TARGET_TYPE_LABEL: Record<TargetType, string> = {
    form: 'Form',
    display: 'Display',
    view: 'View',
    dashboard: 'Dashboard',
};
// The list path a target type's resources are fetched from: the restPath of its CONFIG_TYPES row.
const TARGET_TYPE_ENDPOINT = Object.fromEntries(
    CONFIG_TYPES
        .filter((row): row is TargetRow => row.type in TARGET_TYPE_LABEL)
        .map((row) => [row.type, row.restPath]),
) as Record<TargetType, string>;

// Per action kind, the set of resource types the target picker should
// offer. `link` ("Open") is permissive — any target makes sense as a
// navigation destination. `edit` / `display` are narrow because their
// runtime semantics only resolve against the matching resource type.
const TARGET_TYPES_FOR_KIND: Record<Exclude<ActionKind, 'delete'>, TargetType[]> = {
    link: ['form', 'display', 'view', 'dashboard'],
    edit: ['form'],
    display: ['display'],
};

interface TargetResource { _hid: IValues['_hid']; label?: string; name?: string; bundle?: string | { _hid?: unknown } }

interface FormValues extends IValues {
    label?: string;
    name?: string;
    icon?: string;
    hiddenInLeftSidebar?: boolean;
}

export default function MenuQuickCreate({
    open, onClose, linkHid, actionKind: actionKindProp = 'link',
    bundle, suggestedLabel = '', suggestedIcon = '',
    defaultHiddenInLeftSidebar = false,
    lockedParent,
    targetEditable = false,
    deleteEntityHid,
    editMenu,
    allowExisting = false,
    existingOnly = false,
    onCreated,
}: MenuQuickCreateProps) {
    const isEditMode = !!editMenu;
    // Initial label / name / icon defaults — edit mode pulls from the
    // existing menu, create mode uses the suggestions.
    const initialLabel = editMenu?.label ?? suggestedLabel;
    const initialName = editMenu?.name ?? '';
    const initialIcon = editMenu?.icon ?? suggestedIcon;
    const initialHidden = editMenu?.hiddenInLeftSidebar ?? defaultHiddenInLeftSidebar;
    // Derive the existing action arm + target so the picker opens on
    // the right radio in edit mode.
    const initialActionKind: ActionKind = editMenu?.action?.edit
        ? 'edit'
        : editMenu?.action?.display
            ? 'display'
            : editMenu?.action?.delete
                ? 'delete'
                : 'link';
    const initialTarget = editMenu
        ? getHid(editMenu.action?.[initialActionKind])
        : (linkHid || '');
    const t = useT();
    const [formValues, setFormValues] = useState<FormValues>(() => ({
        _hid: '__MenuQuickCreate__' as unknown as IValues['_hid'],
        label: initialLabel,
        name: initialName,
        icon: initialIcon,
        hiddenInLeftSidebar: initialHidden,
    }));
    // Re-seed local state whenever the dialog opens or the menu being
    // edited changes — otherwise the user would see stale values from
    // the previous open after closing and re-opening for a different
    // action.
    useEffect(() => {
        if (!open) return;
        setFormValues({
            _hid: '__MenuQuickCreate__' as unknown as IValues['_hid'],
            label: initialLabel,
            name: initialName,
            icon: initialIcon,
            hiddenInLeftSidebar: initialHidden,
        });
    }, [open, initialLabel, initialName, initialIcon, initialHidden]);
    const [pickedParent, setPickedParent] = useState<string | undefined>(
        editMenu ? getHid(editMenu.parent) || undefined : undefined,
    );
    useEffect(() => {
        if (!open) return;
        setPickedParent(editMenu ? getHid(editMenu.parent) || undefined : undefined);
    }, [open, editMenu]);
    const parent = lockedParent ?? pickedParent;
    const [chooserOpen, setChooserOpen] = useState(false);
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState<string | null>(null);

    // "Create new" vs "Use existing" mode. Only meaningful when
    // `allowExisting` is set and we're not editing. `existingHid` holds the
    // menu picked through `MenuChooser` in "existing" mode.
    const [mode, setMode] = useState<'create' | 'existing'>('create');
    const [existingHid, setExistingHid] = useState<string | undefined>(undefined);
    const [existingChooserOpen, setExistingChooserOpen] = useState(false);
    useEffect(() => {
        if (!open) return;
        setMode(existingOnly ? 'existing' : 'create');
        setExistingHid(undefined);
    }, [open, existingOnly]);
    // Suppresses the inner Form's default Save button — submit is driven
    // from the dialog's own action row at the bottom.
    const formActionRef = useRef<FormActionRef>(null);

    // Action-kind + target picker state. Only meaningful when
    // `targetEditable` is true; otherwise the props pin them.
    const [actionKindState, setActionKindState] = useState<ActionKind>(
        editMenu ? initialActionKind : actionKindProp,
    );
    const [targetType, setTargetType] = useState<TargetType>('form');
    const [targetHid, setTargetHid] = useState<string>(initialTarget);
    useEffect(() => {
        if (!open) return;
        setActionKindState(editMenu ? initialActionKind : actionKindProp);
        setTargetHid(initialTarget);
    }, [open, editMenu, initialActionKind, actionKindProp, initialTarget]);

    // Action-kind narrowing — `edit`/`display` only accept their
    // matching resource type. Snap the picker accordingly so the user
    // can't get into an inconsistent state.
    const allowedTargetTypes: TargetType[] = actionKindState === 'delete'
        ? []
        : TARGET_TYPES_FOR_KIND[actionKindState];
    useEffect(() => {
        if (allowedTargetTypes.length === 0) return;
        if (!allowedTargetTypes.includes(targetType)) {
            setTargetType(allowedTargetTypes[0]);
            setTargetHid('');
        }
    }, [allowedTargetTypes, targetType]);

    // Load the resource list for the picked target type. Only fires
    // when the dialog is open AND the user has picked a non-delete kind
    // (delete actions need no target).
    const resourceEndpoint = (open && targetEditable && actionKindState !== 'delete')
        ? TARGET_TYPE_ENDPOINT[targetType]
        : undefined;
    const { data: resourceList } = useConfiguration<{ data: Array<TargetResource> }>(resourceEndpoint);
    const resources: TargetResource[] = useMemo(
        () => resourceList?.data ?? [],
        [resourceList],
    );

    // Group the target list by bundle, surfacing the active bundle (the one
    // persisted by the sticky bundle picker, see ACTIVE_BUNDLE_STORAGE_KEY)
    // first so its entries are immediately reachable. Resources carry their
    // bundle as a bare hid (the list endpoints exclude bundle from population).
    // The bundle labels come from the shared bundle list of the bundle
    // directory, read quietly like every reader of it.
    const { data: bundlesData } = useConfiguration<IBundle[] | IListResponse<IBundle>>(
        (open && targetEditable) ? BUNDLE_LIST_PATH : undefined,
        QUIET_FORBIDDEN,
    );
    const bundleLabelByHid = useMemo<Record<string, string>>(() => {
        const out: Record<string, string> = {};
        for (const b of unwrapList(bundlesData)) out[String(b._hid)] = b.label || b.name;
        return out;
    }, [bundlesData]);
    const activeBundleHid = useMemo(
        () => (open ? localStorage.getItem(ACTIVE_BUNDLE_STORAGE_KEY) ?? undefined : undefined),
        [open],
    );
    const groupedResources = useMemo(() => {
        const labelOf = (r: TargetResource) => r.label || r.name || String(r._hid);
        const groups = new Map<string, TargetResource[]>();
        for (const r of resources) {
            const key = getHid(r.bundle);
            const arr = groups.get(key) ?? [];
            arr.push(r);
            groups.set(key, arr);
        }
        for (const arr of groups.values()) {
            arr.sort((a, b) => labelOf(a).localeCompare(labelOf(b)));
        }
        // Active bundle first, then the rest by bundle label, ungrouped last.
        const orderedKeys = [...groups.keys()].sort((a, b) => {
            if (a === activeBundleHid) return -1;
            if (b === activeBundleHid) return 1;
            if (a === '') return 1;
            if (b === '') return -1;
            return (bundleLabelByHid[a] ?? a).localeCompare(bundleLabelByHid[b] ?? b);
        });
        return orderedKeys.map((key) => ({
            bundleHid: key,
            bundleLabel: key ? (bundleLabelByHid[key] ?? key) : t('Other'),
            items: groups.get(key) ?? [],
        }));
    }, [resources, activeBundleHid, bundleLabelByHid, t]);

    // Resolve the parent hid to a `Persona › Menu › Submenu` breadcrumb so
    // the picker shows something readable instead of the bare hid string.
    const { data: allMenus } = useConfiguration<IMenu[]>(open ? '/menus' : undefined);
    const { data: personas } = useConfiguration<IPersona[]>(open ? '/personas' : undefined);
    const parentMenu: IMenu | undefined = useMemo(() => {
        if (!parent || !allMenus) return undefined;
        return allMenus.find((m) => String(m._hid) === parent);
    }, [parent, allMenus]);
    const existingMenuLabel = useMemo<string | undefined>(() => {
        if (!existingHid || !allMenus) return undefined;
        const m = allMenus.find((x) => getHid(x._hid) === existingHid);
        return m ? (m.label || m.name) : existingHid;
    }, [existingHid, allMenus]);
    const parentBreadcrumb = useMemo<string | undefined>(() => {
        if (!parent || !allMenus) return undefined;
        const byHid = new Map<string, IMenu>();
        for (const m of allMenus) byHid.set(String(m._hid), m);
        const chain: IMenu[] = [];
        const visited = new Set<string>();
        let cursor: IMenu | undefined = byHid.get(parent);
        while (cursor && !visited.has(String(cursor._hid))) {
            visited.add(String(cursor._hid));
            chain.unshift(cursor);
            cursor = cursor.parent ? byHid.get(String(cursor.parent)) : undefined;
        }
        if (chain.length === 0) return undefined;
        // The chain's root menu is a persona's `primaryMenu`. Prepend the
        // persona label so the user sees which side of the navigation tree
        // their pick lives on.
        const rootHid = String(chain[0]._hid);
        const persona = personas?.find((p) => String(p.primaryMenu) === rootHid);
        const labels = chain.map((m) => m.label || m.name);
        return persona ? [persona.label || persona.name, ...labels].join(' › ') : labels.join(' › ');
    }, [parent, allMenus, personas]);

    // Name affixes for the machine-name widget.
    // - Standalone menu create  → prefix "menu" (matches FormSchema/etc).
    // - Action under a parent menu → prefix `{parentName}`, suffix "Action"
    //   so an Edit action under `menuWebsites` lands as `menuWebsitesEditAction`.
    //   Falls back to plain "menu" if the parent doesn't have a name yet
    //   (still loading) — the widget recomputes once it does.
    const namePrefix = targetEditable
        ? (parentMenu?.name || 'menu')
        : 'menu';
    const nameSuffix = targetEditable ? 'Action' : undefined;

    /**
     * Synthetic schema for the inner Form. The `name` field references
     * `FieldStringMachineName` (auto-camelCases from the form's `label`
     * field). The `icon` field references `FieldStringIcon` (icon picker).
     * Both are picked up by the widget chain via `defaultInputWidget`'s
     * `widgetType` — no FieldWidget instance lookup needed since we hand a
     * widget-object literal.
     */
    const schema = useMemo<ISchema>(() => ({
        label: {
            _hid: '__menuQuickCreate__label__',
            type: 'field',
            fieldType: 'string',
            bundle: BUNDLE_SYSTEM,
            name: 'label',
            label: 'Label',
        } as unknown as ISchema[string],
        name: {
            _hid: '__menuQuickCreate__name__',
            type: 'field',
            fieldType: 'string',
            bundle: BUNDLE_SYSTEM,
            name: 'name',
            label: 'Name',
            options: {
                prefix: namePrefix,
                ...(nameSuffix ? { suffix: nameSuffix } : {}),
            },
            defaultInputWidget: {
                widgetType: 'FieldWidgetType.67ce1a01b3f4e7a1c0d5e005',
            },
        } as unknown as ISchema[string],
        icon: {
            _hid: '__menuQuickCreate__icon__',
            type: 'field',
            fieldType: 'string',
            bundle: BUNDLE_SYSTEM,
            name: 'icon',
            label: 'Icon',
            optional: true,
            defaultInputWidget: {
                widgetType: 'FieldWidgetType.67ce1a01b3f4e7a1c0d5e001',
            },
        } as unknown as ISchema[string],
        hiddenInLeftSidebar: {
            _hid: '__menuQuickCreate__hidden__',
            type: 'field',
            fieldType: 'boolean',
            bundle: BUNDLE_SYSTEM,
            name: 'hiddenInLeftSidebar',
            label: 'Hide from sidebar (action only)',
            description: 'Action menus point at an existing resource without surfacing as navigation items.',
            optional: true,
        } as unknown as ISchema[string],
    }), [namePrefix, nameSuffix]);

    const initialFormValues = useMemo<IValues>(() => ({
        _hid: '__MenuQuickCreate__' as unknown as IValues['_hid'],
        label: initialLabel,
        name: initialName,
        icon: initialIcon,
        hiddenInLeftSidebar: initialHidden,
    } as unknown as IValues), [initialLabel, initialName, initialIcon, initialHidden]);

    const handleFormChange = useCallback((next: IValues) => {
        setFormValues(next as FormValues);
    }, []);

    // Resolve effective action kind + target. When the picker is exposed,
    // the user's choices override the props.
    const effectiveActionKind: ActionKind = targetEditable ? actionKindState : actionKindProp;
    const effectiveTarget = targetEditable
        ? (effectiveActionKind === 'delete' ? undefined : targetHid)
        : linkHid;

    const useExisting = !isEditMode && (existingOnly || (allowExisting && mode === 'existing'));

    const submit = useCallback(async () => {
        // "Use existing" mode: no POST — just hand the picked menu's hid back.
        if (useExisting) {
            if (!existingHid) {
                setError(t('Pick an existing menu first.'));
                return;
            }
            onCreated?.(existingHid);
            onClose();
            return;
        }
        const label = (formValues.label ?? '').trim();
        const name = (formValues.name ?? '').trim();
        const icon = (formValues.icon ?? '').trim();
        const needsTarget = effectiveActionKind !== 'delete';
        // Delete actions need an entity hid (the menu schema's
        // `action.delete` arm is a `referenceMultiple` to Entity, not a
        // boolean). The host (View Designer) passes the view's entity
        // via `deleteEntityHid`.
        const deleteTargetMissing = effectiveActionKind === 'delete' && !deleteEntityHid;
        if (!label || !name || !parent || (needsTarget && !effectiveTarget) || deleteTargetMissing) {
            setError(deleteTargetMissing
                ? t('Delete actions need an entity context. This dialog was opened without one.')
                : t('Label, name, parent menu and target are required.'));
            return;
        }
        setSaving(true);
        setError(null);
        try {
            const action: IValues = effectiveActionKind === 'delete'
                ? { delete: deleteEntityHid } as unknown as IValues
                : { [effectiveActionKind]: effectiveTarget } as unknown as IValues;
            const payload: IValues = {
                type: 'menu',
                bundle,
                name,
                label,
                // Always send icon — falling back to clearing it when
                // the user removed an existing one. In create mode the
                // empty string is fine (the API treats it as unset).
                icon,
                hiddenInLeftSidebar: !!formValues.hiddenInLeftSidebar,
                parent,
                action,
            } as unknown as IValues;
            const editHid = editMenu ? getHid(editMenu._hid) || undefined : undefined;
            const response = editHid
                ? await Axios.put(`${Config.backend_uri}/menus/${editHid}`, payload)
                : await Axios.post(`${Config.backend_uri}/menus`, payload);
            await queryClient.invalidateQueries({ queryKey: ['/menus'] });
            onCreated?.(getHid(response.data._hid) || (editHid ?? ''));
            onClose();
        } catch (e) {
            const message = e instanceof Error ? e.message : String(e);
            setError(message);
        } finally {
            setSaving(false);
        }
    }, [useExisting, existingHid, formValues, parent, effectiveActionKind, effectiveTarget, bundle, deleteEntityHid, editMenu, onCreated, onClose, t]);

    const canSubmit = useExisting
        ? !!existingHid
        : (!!formValues.label?.trim()
            && !!formValues.name?.trim()
            && !!parent
            && (effectiveActionKind === 'delete' || !!effectiveTarget));

    return (
        <>
            <Modal
                open={open}
                label={isEditMode ? t('Edit menu entry') : useExisting ? t('Use existing menu') : t('Create menu entry')}
                size="sm"
                showApply={false}
                onClose={onClose}
            >
                <Box sx={{ p: 2 }}>
                    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                        {allowExisting && !isEditMode && !existingOnly && (
                            <RadioGroup
                                row
                                value={mode}
                                onChange={(_, v) => setMode(v as 'create' | 'existing')}
                            >
                                <FormControlLabel value="create" control={<Radio size="small" />} label={t('Create new')} />
                                <FormControlLabel value="existing" control={<Radio size="small" />} label={t('Use existing')} />
                            </RadioGroup>
                        )}
                        {useExisting ? (
                            <Box>
                                <Typography variant="caption" sx={{ color: 'text.secondary', display: 'block', mb: 0.5 }}>
                                    {t('Existing menu')}
                                </Typography>
                                <Button
                                    variant="outlined"
                                    size="small"
                                    fullWidth
                                    onClick={() => setExistingChooserOpen(true)}
                                    className={btn.startAligned}
                                    endIcon={<ChevronRightIcon fontSize="small" />}
                                >
                                    <Typography
                                        variant="body2"
                                        sx={{
                                            color: existingHid ? 'text.primary' : 'text.secondary',
                                            flexGrow: 1,
                                            textAlign: 'left',
                                        }}
                                    >
                                        {existingHid
                                            ? (existingMenuLabel ?? t('Loading…'))
                                            : t('Pick an existing menu…')}
                                    </Typography>
                                </Button>
                            </Box>
                        ) : (<>
                        {targetEditable ? (
                            <Box>
                                <Typography variant="caption" sx={{ color: 'text.secondary', display: 'block', mb: 0.5 }}>
                                    {t('Action')}
                                </Typography>
                                <RadioGroup
                                    row
                                    value={effectiveActionKind}
                                    onChange={(_, v) => setActionKindState(v as ActionKind)}
                                    sx={{ mb: 1 }}
                                >
                                    <FormControlLabel value="link" control={<Radio size="small" />} label={t('Open page')} />
                                    <FormControlLabel value="edit" control={<Radio size="small" />} label={t('Edit')} />
                                    <FormControlLabel value="display" control={<Radio size="small" />} label={t('Display')} />
                                    <FormControlLabel value="delete" control={<Radio size="small" />} label={t('Delete')} />
                                </RadioGroup>
                                {effectiveActionKind !== 'delete' && (
                                    <Box sx={{ display: 'flex', gap: 1 }}>
                                        <TextField
                                            select
                                            size="small"
                                            label={t('Target type')}
                                            value={targetType}
                                            onChange={(e) => {
                                                setTargetType(e.target.value as TargetType);
                                                setTargetHid('');
                                            }}
                                            sx={{ width: 160 }}
                                        >
                                            {allowedTargetTypes.map((tt) => (
                                                <MenuItem key={tt} value={tt}>{t(TARGET_TYPE_LABEL[tt])}</MenuItem>
                                            ))}
                                        </TextField>
                                        <TextField
                                            select
                                            size="small"
                                            label={t('Target')}
                                            value={targetHid}
                                            onChange={(e) => setTargetHid(e.target.value)}
                                            sx={{ flexGrow: 1 }}
                                            // Browser-default Select chokes when the
                                            // current value isn't in the list (e.g.
                                            // first render with the inherited prop
                                            // hid). Empty string is a safe sentinel.
                                            SelectProps={{ displayEmpty: true }}
                                        >
                                            <MenuItem value=""><em>{t('Pick a target…')}</em></MenuItem>
                                            {groupedResources.flatMap((g) => [
                                                <ListSubheader key={`group-${g.bundleHid || 'other'}`}>
                                                    {g.bundleLabel}
                                                </ListSubheader>,
                                                ...g.items.map((r) => (
                                                    <MenuItem key={String(r._hid)} value={String(r._hid)}>
                                                        {r.label || r.name || String(r._hid)}
                                                    </MenuItem>
                                                )),
                                            ])}
                                        </TextField>
                                    </Box>
                                )}
                            </Box>
                        ) : (
                            <Typography variant="caption" color="text.secondary">
                                {t('Target')}: {linkHid}
                            </Typography>
                        )}
                        {!lockedParent && (
                            <Box>
                                <Typography variant="caption" sx={{ color: 'text.secondary', display: 'block', mb: 0.5 }}>
                                    {t('Parent menu')}
                                </Typography>
                                <Button
                                    variant="outlined"
                                    size="small"
                                    fullWidth
                                    onClick={() => setChooserOpen(true)}
                                    className={btn.startAligned}
                                    endIcon={<ChevronRightIcon fontSize="small" />}
                                >
                                    <Typography
                                        variant="body2"
                                        sx={{
                                            color: parent ? 'text.primary' : 'text.secondary',
                                            flexGrow: 1,
                                            textAlign: 'left',
                                        }}
                                    >
                                        {parent
                                            ? (parentBreadcrumb ?? t('Loading…'))
                                            : t('Pick parent menu…')}
                                    </Typography>
                                </Button>
                            </Box>
                        )}
                        <Form
                            appliesOnChange={false}
                            hid="menuQuickCreate"
                            name="menuQuickCreate"
                            schema={schema}
                            values={initialFormValues}
                            onChange={handleFormChange}
                            // `actionRef` suppresses the Form's internal
                            // Save button — submit lives in the dialog's
                            // action row below.
                            actionRef={formActionRef}
                            // Editor-internal — don't publish the form's
                            // values into the global `formValues` data
                            // context (would mix with any surrounding form).
                            publishContext={false}
                        />
                        </>)}
                        {error && (
                            <Typography variant="body2" color="error">
                                {error}
                            </Typography>
                        )}
                    </Box>
                    <Box sx={{ display: 'flex', justifyContent: 'flex-end', pt: 1 }}>
                        <Button
                            onClick={submit}
                            variant="contained"
                            disabled={saving || !canSubmit}
                        >
                            {saving
                                ? (isEditMode ? t('Saving…') : t('Creating…'))
                                : useExisting ? t('Add') : (isEditMode ? t('Save') : t('Create'))}
                        </Button>
                    </Box>
                </Box>
            </Modal>
            <MenuChooser
                open={chooserOpen}
                onClose={() => setChooserOpen(false)}
                value={parent}
                onSelect={setPickedParent}
                title={t('Pick parent menu')}
            />
            {(allowExisting || existingOnly) && (
                <MenuChooser
                    open={existingChooserOpen}
                    onClose={() => setExistingChooserOpen(false)}
                    value={existingHid}
                    onSelect={setExistingHid}
                    title={t('Pick an existing menu')}
                    // Header actions are usually hidden-from-sidebar menus —
                    // show them by default so they're reachable here.
                    includeHidden
                />
            )}
        </>
    );
}
