import type { DisplayLabelMode, FieldDisplayVariant, IFieldsDisplayWidgetProps, IFieldString, IFieldWidget, IValues } from 'herp-types';
import { Tooltip, Typography } from '@mui/material';
import { format as formatDate, isValid } from 'date-fns';
import HtmlComment from '../../../../utils/HtmlComment';
import { useT } from '../../../translation/Translation';
import { FieldDisplayLabel, resolveDisplayLabel } from '../FieldDisplayLabel';

interface IFieldDateRelativeWidgetConfiguration extends IValues {
    displayLabel?: DisplayLabelMode;
    variant?: FieldDisplayVariant;
}

/**
 * Pick a human unit + count and ONE translatable template per unit (always the
 * plural form, e.g. `$count minutes ago`). Singular/plural is handled IN the
 * translation via the `{{d(...)}}` plural selector on `$count`, e.g.
 * `$count minutes ago` → `vor $count {{d($count = 1 >> Minute; >> Minuten)}}` —
 * so the widget stays count-agnostic.
 */
function relativeParts(date: Date): { template: string; count: number } {
    const diffMs = Date.now() - date.getTime();
    const future = diffMs < 0;
    const sec = Math.abs(diffMs) / 1000;
    if (sec < 45) return { template: 'just now', count: 0 };

    let count: number;
    let unit: string;
    if (sec / 60 < 60) { count = Math.max(1, Math.round(sec / 60)); unit = 'minute'; }
    else if (sec / 3600 < 24) { count = Math.round(sec / 3600); unit = 'hour'; }
    else if (sec / 86400 < 30) { count = Math.round(sec / 86400); unit = 'day'; }
    else if (sec / 2592000 < 12) { count = Math.round(sec / 2592000); unit = 'month'; }
    else { count = Math.round(sec / 31536000); unit = 'year'; }

    const template = future ? `in $count ${unit}s` : `$count ${unit}s ago`;
    return { template, count };
}

/**
 * Relative-time date display widget — renders "5 minutes ago" / "in 3 days" etc.
 * via the translation layer (`$count` variable), so the phrasing localizes.
 */
function FieldDateRelative(props: IFieldsDisplayWidgetProps<string, IFieldString, IFieldWidget<IFieldDateRelativeWidgetConfiguration>>) {
    const { value, field, display, widget } = props;
    const t = useT();
    const date = value ? new Date(value) : undefined;
    const valid = !!date && isValid(date);

    const variant = widget?.configuration?.variant ? widget.configuration.variant : 'default';
    const effectiveVariant: FieldDisplayVariant = variant === 'default' ? 'body1' : variant;
    const labelMode = resolveDisplayLabel(widget, display);

    const parts = valid ? relativeParts(date as Date) : undefined;
    // Absolute date shown on hover — the relative text trades precision for
    // readability, so keep the exact timestamp one tooltip away.
    const exact = valid ? (() => {
        try { return formatDate(date as Date, 'dd.MM.yyyy HH:mm:ss'); }
        catch { return (date as Date).toISOString(); }
    })() : '';

    return (
        <div>
            <HtmlComment text="Display Widget: FieldDateRelative " />
            <FieldDisplayLabel
                field={field}
                hasValue={valid}
                mode={labelMode}
                inlineVariant={effectiveVariant}
            >
                {parts && (
                    <Tooltip title={exact} placement="top" arrow>
                        <Typography variant={effectiveVariant} component="span">
                            {t(parts.template, { '$count': parts.count })}
                        </Typography>
                    </Tooltip>
                )}
            </FieldDisplayLabel>
        </div>
    );
}

export default FieldDateRelative;
