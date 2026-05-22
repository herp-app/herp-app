import type { ISchema, IValues } from 'herp-types';
import {
    Box,
    Button,
    Dialog,
    DialogActions,
    DialogContent,
    DialogTitle,
    IconButton,
    Typography,
} from '@mui/material';
import CloseIcon from '@mui/icons-material/Close';
import Axios from 'axios';
import { useCallback, useMemo, useState } from 'react';
import Config from '../../../../Config';
import { queryClient } from '../../../../Initializer';
import Form from '../../../../components/forms/Form';
import MenuChooser from '../../../../components/menus/MenuChooser';
import { useT } from '../../../../components/translation/Translation';

const BUNDLE_SYSTEM = 'Bundle.60225c7f7b6d3248e45a5f00';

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
    /** Called once the menu has been created. The hid is the real backend hid. */
    onCreated?: (menuHid: string) => void;
}

interface FormValues extends IValues {
    label?: string;
    name?: string;
    icon?: string;
    hiddenInLeftSidebar?: boolean;
}

export default function MenuQuickCreate({
    open, onClose, linkHid, actionKind = 'link',
    bundle, suggestedLabel = '', suggestedIcon = '',
    defaultHiddenInLeftSidebar = false,
    onCreated,
}: MenuQuickCreateProps) {
    const t = useT();
    const [formValues, setFormValues] = useState<FormValues>(() => ({
        _hid: '__MenuQuickCreate__' as unknown as IValues['_hid'],
        label: suggestedLabel,
        name: '',
        icon: suggestedIcon,
        hiddenInLeftSidebar: defaultHiddenInLeftSidebar,
    }));
    const [parent, setParent] = useState<string | undefined>(undefined);
    const [chooserOpen, setChooserOpen] = useState(false);
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState<string | null>(null);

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
    }), []);

    const initialFormValues = useMemo<IValues>(() => ({
        _hid: '__MenuQuickCreate__' as unknown as IValues['_hid'],
        label: suggestedLabel,
        name: '',
        icon: suggestedIcon,
        hiddenInLeftSidebar: defaultHiddenInLeftSidebar,
    } as unknown as IValues), [suggestedLabel, suggestedIcon, defaultHiddenInLeftSidebar]);

    const handleFormChange = useCallback((next: IValues) => {
        setFormValues(next as FormValues);
    }, []);

    const submit = useCallback(async () => {
        const label = (formValues.label ?? '').trim();
        const name = (formValues.name ?? '').trim();
        const icon = (formValues.icon ?? '').trim();
        if (!label || !name || !parent || !linkHid) {
            setError(t('Label, name and parent menu are required.'));
            return;
        }
        setSaving(true);
        setError(null);
        try {
            const payload: IValues = {
                type: 'menu',
                bundle,
                name,
                label,
                ...(icon ? { icon } : {}),
                ...(formValues.hiddenInLeftSidebar ? { hiddenInLeftSidebar: true } : {}),
                parent,
                action: {
                    [actionKind]: linkHid,
                },
            } as unknown as IValues;
            const response = await Axios.post(`${Config.backend_uri}/menus`, payload);
            await queryClient.invalidateQueries({ queryKey: ['/menus'] });
            onCreated?.(response.data._hid?.toString() ?? '');
            onClose();
        } catch (e) {
            const message = e instanceof Error ? e.message : String(e);
            setError(message);
        } finally {
            setSaving(false);
        }
    }, [formValues, parent, linkHid, bundle, actionKind, onCreated, onClose, t]);

    const canSubmit = !!formValues.label?.trim() && !!formValues.name?.trim() && !!parent;

    return (
        <>
            <Dialog open={open} onClose={onClose} maxWidth="sm" fullWidth>
                <DialogTitle sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    {t('Create menu entry')}
                    <IconButton size="small" onClick={onClose}>
                        <CloseIcon />
                    </IconButton>
                </DialogTitle>
                <DialogContent dividers>
                    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                        <Typography variant="caption" color="text.secondary">
                            {t('Target')}: {linkHid}
                        </Typography>
                        <Form
                            hid="menuQuickCreate"
                            name="menuQuickCreate"
                            schema={schema}
                            values={initialFormValues}
                            onChange={handleFormChange}
                            // Editor-internal — don't publish the form's
                            // values into the global `formValues` data
                            // context (would mix with any surrounding form).
                            publishContext={false}
                        />
                        <Box>
                            <Typography variant="caption" sx={{ color: 'text.secondary', display: 'block', mb: 0.5 }}>
                                {t('Parent menu')}
                            </Typography>
                            <Button
                                variant="outlined"
                                size="small"
                                fullWidth
                                onClick={() => setChooserOpen(true)}
                                sx={{ textTransform: 'none', justifyContent: 'flex-start' }}
                            >
                                <Typography
                                    variant="body2"
                                    sx={{ color: parent ? 'text.primary' : 'text.secondary' }}
                                >
                                    {parent ?? t('Pick parent menu…')}
                                </Typography>
                            </Button>
                        </Box>
                        {error && (
                            <Typography variant="body2" color="error">
                                {error}
                            </Typography>
                        )}
                    </Box>
                </DialogContent>
                <DialogActions>
                    <Button onClick={onClose}>{t('Cancel')}</Button>
                    <Button
                        onClick={submit}
                        variant="contained"
                        disabled={saving || !canSubmit}
                    >
                        {saving ? t('Creating…') : t('Create')}
                    </Button>
                </DialogActions>
            </Dialog>
            <MenuChooser
                open={chooserOpen}
                onClose={() => setChooserOpen(false)}
                value={parent}
                onSelect={setParent}
                title={t('Pick parent menu')}
            />
        </>
    );
}
