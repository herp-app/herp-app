import type { IFieldReferenceMultiple, IFieldsInputWidgetProps, IFieldWidget, IValues } from 'herp-types';
import type { ReactNode } from 'react';
import type { ReferenceCandidate } from './referenceMultipleTargets';
import {
    Box,
    Button,
    Chip,
    InputAdornment,
    List,
    ListItemButton,
    ListItemText,
    ListSubheader,
    TextField,
    Typography,
} from '@mui/material';
import SearchIcon from '@mui/icons-material/Search';
import { Fragment, useEffect, useMemo, useState } from 'react';
import { Modal } from '../../../../app/modal/Modal';
import { getHid } from '../../../../utils/helper';
import { derivePopulatePaths } from '../../../../utils/referenceTemplate';
import { useReferenceLabeller, widgetLabelTemplate } from '../../../../utils/useReferenceLabel';
import useContentById from '../../../../utils/useContentById';
import { QUIET_FORBIDDEN } from '../../../../utils/quietStatuses';
import { useT } from '../../../translation/Translation';
import { isFieldInputDisabled } from '../../FieldUtils';
import ReferenceTypeLabel from './ReferenceTypeLabel';
import useReferenceCandidates from './useReferenceCandidates';
import { referenceTypeOf, referenceTypes } from './referenceMultipleTargets';

/**
 * @file Modal picker of a reference-multiple field: a button showing the current record (with its
 * entity label) opens a modal to pick another. A field listing its `references` shows them as a
 * type column (entity labels) next to the records of the chosen type; a field listing none accepts
 * any content entity and searches records across all search-enabled entities instead. The current
 * record is read quietly: one the editor may not read shows as "No access to this record.".
 * The records are named by the label override (`labelTemplate`), else by their own label (`_label`).
 * The override names only the records of the types it fits (useReferenceLabeller).
 */

interface IFieldReferenceMultipleModalConfiguration extends IValues {
    /** Label override with pills of the referenced record; empty shows the record's own label. */
    template?: string;
}

/**
 * Modal picker for `referenceMultiple` fields. Renders a button that
 * shows the current selection's label (or "Pick…" when empty). Clicking
 * opens a modal:
 *   - With `references`: a left column with one entry per type (its entity
 *     label); the right column lists the records of the picked type with a
 *     search field.
 *   - Without `references` (any content entity): one search field; the hits
 *     of all search-enabled entities are grouped under their entity labels.
 *   - Click an item to stage it; "Apply" takes it over and closes the
 *     modal, closing without applying discards the staged change.
 *
 * The current value is normalised to a hid string the same way
 * `FieldReferenceMultipleDefault` does — values can arrive as populated
 * objects from the backend.
 */
function FieldReferenceMultipleModal(props: IFieldsInputWidgetProps<string, IFieldReferenceMultiple, IFieldWidget<IFieldReferenceMultipleModalConfiguration>>) {
    const t = useT();
    const { value, field, onChange, onBlur, widget, formConfiguration } = props;

    const types = useMemo(() => referenceTypes(field), [field]);
    const anyType = types.length === 0;
    // The label override names the records of the types it fits; the reference chains its pills
    // walk are populated.
    const labelTemplate = widgetLabelTemplate(widget);
    const labelOf = useReferenceLabeller(labelTemplate, types);
    const populate = useMemo(() => derivePopulatePaths(labelTemplate), [labelTemplate]);

    const valueHid = value ? getHid(value) : undefined;
    const valueType = referenceTypeOf(valueHid);

    // Resolve the current value's label so the trigger button shows
    // something meaningful before any list is fetched. The link may point at a
    // record the editor cannot read: an expected answer (quiet 403, not retried).
    const { data: currentContent, error: currentError } = useContentById<IValues>(valueHid, populate.length > 0 ? { populate } : undefined, { meta: QUIET_FORBIDDEN.meta });
    const currentForbidden = currentError?.response?.status === 403;

    const [open, setOpen] = useState(false);
    const [activeType, setActiveType] = useState<string | undefined>(() => types[0]);
    const [search, setSearch] = useState('');
    const [stagedSelection, setStagedSelection] = useState<string | undefined>(valueHid);

    // Reset state whenever the modal opens — start from the currently saved
    // value and the first reference type. Closing without "Apply"
    // discards any staged change.
    useEffect(() => {
        if (!open) return;
        setStagedSelection(valueHid);
        setActiveType(types[0]);
        setSearch('');
    }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

    const listedTypes = useMemo(() => (activeType ? [activeType] : []), [activeType]);
    const { candidates, loading, term } = useReferenceCandidates({
        types: listedTypes,
        anyType,
        term: search,
        labelTemplate,
        enabled: open,
    });

    // Client-side filtering complements the listed types' server search: it gives instant
    // feedback while the debounce is pending and covers nested/populated label paths the
    // server-side `$regex` cannot match. The cross-entity search matches outside the label too,
    // so its hits stay as they are.
    const visibleItems = useMemo<ReferenceCandidate[]>(() => {
        if (anyType || !search) return candidates;
        const s = search.toLowerCase();
        return candidates.filter((item) => item.name.toLowerCase().includes(s));
    }, [anyType, candidates, search]);

    const triggerLabel = useMemo(() => {
        if (currentContent && valueHid && getHid(currentContent) === valueHid) {
            return labelOf(currentContent) || valueHid;
        }
        if (valueHid && currentForbidden) return t('No access to this record.');
        if (valueHid) return valueHid;
        return t('Pick…');
    }, [currentContent, currentForbidden, valueHid, labelOf, t]);

    const handleApply = () => {
        const next = stagedSelection ?? null;
        onChange(next);
        onBlur(next);
        setOpen(false);
    };

    const handleClear = () => {
        setStagedSelection(undefined);
    };

    const emptyText = anyType
        ? (term ? t('No matching items.') : t('Type to search records…'))
        : (search ? t('No matching items.') : t('No items of this type.'));

    const renderItem = (item: ReferenceCandidate, secondary?: ReactNode) => (
        <ListItemButton
            key={item.value}
            selected={item.value === stagedSelection}
            onClick={() => setStagedSelection(item.value)}
        >
            <ListItemText
                primary={item.name || item.value}
                secondary={secondary}
                primaryTypographyProps={{ variant: 'body2' }}
                secondaryTypographyProps={{ variant: 'caption' }}
            />
        </ListItemButton>
    );

    // The hits of the cross-entity search, under a header per entity (they arrive contiguous per type).
    const renderGroupedItems = () => visibleItems.map((item, index) => (
        <Fragment key={item.value}>
            {(index === 0 || visibleItems[index - 1].type !== item.type) && (
                <ListSubheader sx={{ lineHeight: '28px', fontSize: '0.75rem', fontWeight: 500 }}>
                    <ReferenceTypeLabel type={item.type} />
                </ListSubheader>
            )}
            {renderItem(item)}
        </Fragment>
    ));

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
                sx={{ textTransform: 'none', justifyContent: 'flex-start', maxWidth: '100%', gap: 1 }}
                fullWidth
            >
                {valueType && (anyType || types.length > 1) && (
                    <Chip
                        size="small"
                        variant="outlined"
                        label={<ReferenceTypeLabel type={valueType} />}
                        sx={{ height: 20, fontSize: '0.7rem', flexShrink: 0 }}
                    />
                )}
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
                    {!anyType && (
                        <Box sx={{ width: 200, borderRight: 1, borderColor: 'divider', overflow: 'auto' }}>
                            <List dense disablePadding>
                                {types.map((type) => (
                                    <ListItemButton
                                        key={type}
                                        selected={type === activeType}
                                        onClick={() => {
                                            setActiveType(type);
                                            setSearch('');
                                        }}
                                    >
                                        <ListItemText
                                            primary={<ReferenceTypeLabel type={type} />}
                                            primaryTypographyProps={{ variant: 'body2' }}
                                        />
                                    </ListItemButton>
                                ))}
                            </List>
                        </Box>
                    )}
                    <Box sx={{ flexGrow: 1, display: 'flex', flexDirection: 'column', minWidth: 0 }}>
                        <Box sx={{ p: 1, borderBottom: 1, borderColor: 'divider' }}>
                            <TextField
                                size="small"
                                fullWidth
                                autoFocus={anyType}
                                placeholder={anyType ? t('Search records…') : t('Search…')}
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
                            {loading && (
                                <Typography variant="body2" color="text.secondary" sx={{ p: 2 }}>
                                    {t('Loading…')}
                                </Typography>
                            )}
                            {!loading && visibleItems.length === 0 && (
                                <Typography variant="body2" color="text.secondary" sx={{ p: 2 }}>
                                    {emptyText}
                                </Typography>
                            )}
                            <List dense disablePadding>
                                {anyType
                                    ? renderGroupedItems()
                                    : visibleItems.map((item) => renderItem(item, item.value))}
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
