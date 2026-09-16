import type { IFieldsDisplayWidgetProps, IFieldString, IFieldWidget, IValues } from 'herp-types';
import FieldDateDefault from './FieldDateDefault';

/**
 * LEGACY — the former relative-only date widget. Superseded by FieldDateDefault, which
 * shows either form and switches by click; this renders through it with
 * `defaultMode: relative`, so existing configurations look as before and gain the
 * switch. Kept until no configuration references its widget type anymore.
 */
function FieldDateRelative(props: IFieldsDisplayWidgetProps<string, IFieldString, IFieldWidget<IValues>>) {
    const { widget } = props;
    const legacyWidget = widget
        ? { ...widget, configuration: { ...(widget.configuration ?? {}), defaultMode: 'relative' as const } }
        : undefined;
    return <FieldDateDefault {...props} widget={legacyWidget} />;
}

export default FieldDateRelative;
