import type { IElementBadgeVariant, IValues } from 'herp-types';
import { hasExpressions } from 'herp-expressions';
import { Icon, StatusChip } from 'herp-ui';
import { useMemo } from 'react';
import useDataContextResolver from '../../app/dataContext/useDataContextResolver';
import HtmlComment from '../../utils/HtmlComment';
import { useT } from '../translation/Translation';
import { chipColorOf } from '../../utils/colorValue';
import styles from './LayoutBadge.module.css';

/**
 * @file Renderer of the `badge` layout element (`{ text, color?, icon?, wrapper? }`): a herp-ui
 * StatusChip, tinted in the author's colour (an accent key, another MUI colour name or a hex value,
 * the chip maps them) with the optional icon, its text resolved through the data context like
 * LayoutText. When it appears is a layout condition, not badge logic. `wrapper`: `card` frames it
 * in the kit's card look, `plain` gives it its own line, `none` renders the chip alone.
 */

export default function LayoutBadge({ badge }: { badge: IElementBadgeVariant }) {
    const t = useT();
    const wrapper = badge.wrapper ?? 'plain';
    const rawText = badge.text ?? '';

    // Resolve expression templates; skip the work (and the fresh-ref churn) for
    // static text — mirrors LayoutText.
    const resolveInput = useMemo<IValues | undefined>(
        () => (hasExpressions(rawText) ? ({ _hid: '__LayoutBadge__', text: rawText } as IValues) : undefined),
        [rawText],
    );
    const { resolved } = useDataContextResolver<IValues & { text?: string }>(resolveInput);
    const text = (typeof resolved?.text === 'string' ? resolved.text : undefined) ?? rawText;

    const chip = (
        <StatusChip
            // Static text is a UI string; a resolved expression is data (e.g. an SKU)
            // and must not be reported as untranslated.
            label={resolveInput ? text : t(text)}
            color={chipColorOf(badge.color)}
            icon={badge.icon ? <Icon name={badge.icon} size="sm" /> : undefined}
        />
    );
    const marker = <HtmlComment text="ELEMENT: LayoutBadge" />;

    if (wrapper === 'card') {
        return <div className={styles.card}>{marker}{chip}</div>;
    }
    if (wrapper === 'none') {
        return <>{marker}{chip}</>;
    }
    return <div className={styles.plain}>{marker}{chip}</div>;
}
