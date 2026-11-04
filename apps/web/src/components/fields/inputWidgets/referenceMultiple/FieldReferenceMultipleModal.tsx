import type { IFieldReferenceMultiple, IFieldsInputWidgetProps, IFieldWidget, IFilter, IValues } from 'herp-types';
import {
    Box,
    Button,
    InputAdornment,
    List,
    ListItemButton,
    ListItemText,
    TextField,
    Typography,
} from '@mui/material';
import SearchIcon from '@mui/icons-material/Search';
import { useEffect, useMemo, useState } from 'react';
import { Modal } from '../../../../app/modal/Modal';
import { getHid, getLabel } from '../../../../utils/helper';
import useContent from '../../../../utils/useContent';
import useContentById from '../../../../utils/useContentById';
import useDebouncedValue from '../../../../utils/useDebouncedValue';
import { useT } from '../../../translation/Translation';
import getFetchPathById from '../../../../utils/getFetchPathById';
import { buildReferenceSearchFilter, deriveTypeSearchLabelFields } from '../reference/referenceWidgetHelpers';
import { isFieldInputDisabled } from '../../FieldUtils';

/**
 * @file Modal picker widget for referenceMultiple fields: pick the type on the left, search and pick an item on the right.
 */

interface IFieldReferenceMultipleModalConfiguration extends IValues {
    labelField?: string;
}

/**
 * Modal picker for `referenceMultiple` fields. Renders a button that
 * shows the current selection's label (or "Pick…" when empty). Clicking
 * opens a modal:
 *   - Left column: type selector — one entry per `field.references[i].type`.
 *     Items for a type are loaded lazily on first selection.
 *   - Right column: search field + scrollable list of items for the
 *     currently picked type. Click an item to select it; the selection is
 *     held inside the modal until "Apply" is clicked.
 *   - "Apply" takes the staged selection and closes the modal.
 *   - The close icon throws the staged change away.
 *
 * The current value is normalised to a hid string the same way
 * `FieldReferenceMultipleDefault` does — values can arrive as populated
 * objects from the backend.
 */
function FieldReferenceMultipleModal(props: IFieldsInputWidgetProps<string, IFieldReferenceMultiple, IFieldWidget<IFieldReferenceMultipleModalConfiguration>>) {
    const t = useT();
    const { value, initialValue, field, onChange, onBlur, widget, formConfiguration } = props;

    const references = (field as IFieldReferenceMultiple).references ?? [];
    const labelField = widget?.configuration?.labelField;

    const valueHid = value ? getHid(value) : undefined;
    const initialValueHid = initialValue ? getHid(initialValue) : undefined;

    // Resolve the current value's label so the trigger button shows
    // something meaningful before any list is fetched.
    const { data: currentContent } = useContentById<IValues>(initialValueHid);

    const [open, setOpen] = useState(false);
    const [activeType, setActiveType] = useState<string | undefined>(() => references[0]?.type);
    const [search, setSearch] = useState('');
    const [stagedSelection, setStagedSelection] = useState<string | undefined>(valueHid);

    // Reset state whenever the modal opens — start from the currently saved
    // value and the first reference type. Closing without "Apply"
    // discards any staged change.
    useEffect(() => {
        if (!open) return;
        setStagedSelection(valueHid);
        setActiveType(references[0]?.type);
        setSearch('');
    }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

    const listPath = activeType ? getFetchPathById(activeType) : undefined;

    // Server-side search: each type's list is fetched capped (default limit),
    // so items beyond the cap are unreachable by the client-side filter below.
    // The debounced term goes to the server as a `$regex` on the label
    // field(s) — resolved PER TARGET TYPE: the widget's configured labelField
    // wins; without one the field(s) are auto-derived from that type's loaded
    // items (the same auto label keys getLabel displays), latched per type
    // against zero-hit oscillation. The term changes the query key, so
    // react-query refetches the active type's list.
    const debouncedSearch = useDebouncedValue(search.trim(), 300);
    const [autoLabelFields, setAutoLabelFields] = useState<Record<string, string>>({});
    const requestFilter = useMemo<IFilter | undefined>(() => activeType
        ? buildReferenceSearchFilter({
            term: debouncedSearch,
            labelField: labelField ?? autoLabelFields[activeType],
        })
        : undefined, [activeType, debouncedSearch, labelField, autoLabelFields]);

    const { data: list, isFetching } = useContent<IValues>(open ? listPath : undefined, requestFilter ? { filter: requestFilter } : undefined);

    // Derive/refresh the active type's auto search field from its unsearched
    // page — latched (never un-derived) so a zero-hit search cannot oscillate
    // the fetches; the helper returns the previous map unchanged when nothing
    // new is derivable, so the state settles without re-render loops.
    useEffect(() => {
        if (!activeType || labelField || debouncedSearch) {
            return;
        }
        setAutoLabelFields(prev => deriveTypeSearchLabelFields(prev, [{ type: activeType, data: list?.data }]));
    }, [activeType, labelField, debouncedSearch, list]);

    // Client-side filtering stays as a complement: it gives instant feedback
    // while the debounce is pending and covers nested/populated label paths
    // the server-side `$regex` cannot match.
    const visibleItems = useMemo<IValues[]>(() => {
        const arr = list?.data ?? [];
        if (!search) return arr;
        const s = search.toLowerCase();
        return arr.filter((item) => getLabel(item, labelField).toLowerCase().includes(s));
    }, [list, search, labelField]);

    const triggerLabel = useMemo(() => {
        if (currentContent && initialValueHid) {
            return getLabel(currentContent, labelField) || initialValueHid;
        }
        if (valueHid) return valueHid;
        return t('Pick…');
    }, [currentContent, initialValueHid, valueHid, labelField, t]);

    const handleApply = () => {
        const next = stagedSelection ?? null;
        onChange(next);
        onBlur(next);
        setOpen(false);
    };

    const handleClear = () => {
        setStagedSelection(undefined);
    };

    return (
        <Box sx={{ my: 1 }}>
            <Typography variant="caption" sx={{ display: 'block', color: 'text.secondary', mb: 0.5 }}>
                {t(field.label)}
            </Typography>
            <Button
                variant="outlined"
                size="small"
                disabled={isFieldInputDisabled(field, formConfiguration)}
                onClick={() => setOpen(true)}
                sx={{ textTransform: 'none', justifyContent: 'flex-start', maxWidth: '100%' }}
                fullWidth
            >
                <Typography
                    variant="body2"
                    sx={{
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap',
                        color: valueHid ? 'text.primary' : 'text.secondary',
                    }}
                >
                    {triggerLabel}
                </Typography>
            </Button>
            {field.description && (
                <Typography variant="caption" sx={{ display: 'block', color: 'text.secondary', mt: 0.5 }}>
                    {t(field.description)}
                </Typography>
            )}

            <Modal open={open} label={t(field.label)} size="md" onApply={handleApply} onClose={() => setOpen(false)}>
                <Box sx={{ display: 'flex', flexDirection: 'column' }}>
                <Box sx={{ display: 'flex', height: 480 }}>
                    <Box sx={{ width: 200, borderRight: 1, borderColor: 'divider', overflow: 'auto' }}>
                        <List dense disablePadding>
                            {references.map((ref) => (
                                <ListItemButton
                                    key={ref.type}
                                    selected={ref.type === activeType}
                                    onClick={() => {
                                        setActiveType(ref.type);
                                        setSearch('');
                                    }}
                                >
                                    <ListItemText
                                        primary={ref.type}
                                        primaryTypographyProps={{ variant: 'body2' }}
                                    />
                                </ListItemButton>
                            ))}
                        </List>
                    </Box>
                    <Box sx={{ flexGrow: 1, display: 'flex', flexDirection: 'column', minWidth: 0 }}>
                        <Box sx={{ p: 1, borderBottom: 1, borderColor: 'divider' }}>
                            <TextField
                                size="small"
                                fullWidth
                                placeholder={t('Search…')}
                                value={search}
                                onChange={(e) => setSearch(e.target.value)}
                                InputProps={{
                                    startAdornment: (
                                        <InputAdornment position="start">
                                            <SearchIcon sx={{ fontSize: 16, color: 'text.disabled' }} />
                                        </InputAdornment>
                                    ),
                                }}
                            />
                        </Box>
                        <Box sx={{ flexGrow: 1, overflow: 'auto' }}>
                            {isFetching && (
                                <Typography variant="body2" color="text.secondary" sx={{ p: 2 }}>
                                    {t('Loading…')}
                                </Typography>
                            )}
                            {!isFetching && visibleItems.length === 0 && (
                                <Typography variant="body2" color="text.secondary" sx={{ p: 2 }}>
                                    {search ? t('No matching items.') : t('No items of this type.')}
                                </Typography>
                            )}
                            <List dense disablePadding>
                                {visibleItems.map((item) => {
                                    const id = String(item._hid);
                                    const label = getLabel(item, labelField) || id;
                                    const isStaged = id === stagedSelection;
                                    return (
                                        <ListItemButton
                                            key={id}
                                            selected={isStaged}
                                            onClick={() => setStagedSelection(id)}
                                        >
                                            <ListItemText
                                                primary={label}
                                                secondary={id}
                                                primaryTypographyProps={{ variant: 'body2' }}
                                                secondaryTypographyProps={{ variant: 'caption' }}
                                            />
                                        </ListItemButton>
                                    );
                                })}
                            </List>
                        </Box>
                    </Box>
                </Box>
                <Box sx={{ display: 'flex', p: 1, borderTop: 1, borderColor: 'divider' }}>
                    <Button onClick={handleClear} color="inherit">
                        {t('Clear')}
                    </Button>
                </Box>
                </Box>
            </Modal>
        </Box>
    );
}

export default FieldReferenceMultipleModal;
