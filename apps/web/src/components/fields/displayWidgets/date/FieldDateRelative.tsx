import type { DisplayLabelMode, FieldDisplayVariant, IFieldsDisplayWidgetProps, IFieldString, IFieldWidget, IValues } from 'herp-types';
import { Tooltip, Typography } from '@mui/material';
import { format as formatDate, isValid } from 'date-fns';
import HtmlComment from '../../../../utils/HtmlComment';
import { relativeParts } from '../../../../utils/relativeTime';
import { useT } from '../../../translation/Translation';
import { FieldDisplayLabel, resolveDisplayLabel } from '../FieldDisplayLabel';

interface IFieldDateRelativeWidgetConfiguration extends IValues {
    displayLabel?: DisplayLabelMode;
    variant?: FieldDisplayVariant;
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
