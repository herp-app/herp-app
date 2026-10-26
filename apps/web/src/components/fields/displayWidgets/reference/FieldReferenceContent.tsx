import type { DisplayLabelMode, IDisplay, IEntity, IFieldReference, IFieldsDisplayWidgetProps, IFieldWidget, ISchema, IValues } from 'herp-types';
import { parseContentType } from 'herp-types';
import { Skeleton, Typography } from '@mui/material';
import { useEffect, useState } from 'react';
import { getHid } from '../../../../utils/helper';
import HtmlComment from '../../../../utils/HtmlComment';
import useConfiguration from '../../../../utils/useConfiguration';
import useContentById, { isNotFoundError } from '../../../../utils/useContentById';
import T from '../../../translation/Translation';
import { useAtomValue } from 'jotai';
import { displayStateAtom } from '../../../displays/DisplayContext';
import DisplayFieldsLayer from '../../../displays/DisplayFieldsLayer';
import { FieldDisplayLabel, resolveDisplayLabel } from '../FieldDisplayLabel';

/**
 * @file Display widget `FieldReferenceContent`: renders the referenced document inside the current
 * display, with the layouts of a configured display.
 */

interface IFieldReferenceDisplayWidgetConfiguration extends IValues {
    displayLabel?: DisplayLabelMode;
    display?: IDisplay;
}

function FieldReferenceContent(props: IFieldsDisplayWidgetProps<string | IValues, IFieldReference, IFieldWidget<IFieldReferenceDisplayWidgetConfiguration>>) {
    const { value, field, display, widget } = props;
    const [reference, setReference] = useState<IValues | undefined>(typeof value === 'string' ? undefined : value);
    const referenceRef = parseContentType(field.reference.type);
    const { data: entity } = useConfiguration<IEntity>(`/entities/${referenceRef?.bundle}/${referenceRef?.entity}`);
    const { data: content, error: contentError } = useContentById(value && typeof value === 'string' ? getHid(value) : undefined, undefined, { staleTime: 1000 * 60 * 5 });
    const { layouts: ambientLayouts } = useAtomValue(displayStateAtom);
    // Prefer the layouts of the display chosen in THIS widget's config —
    // that's the whole point of the "Display Content" widget. The
    // surrounding `displayStateAtom` is only used as a fallback when no
    // widget-level display was picked (e.g. inside a parent display that
    // wants child fields to follow its own layout).
    //
    // `widget.configuration.display` carries two possible shapes:
    //   - hid string  → freshly picked in the widget config form; we have
    //                   to fetch the Display doc to read its layouts.
    //   - embedded IDisplay object → already populated by the backend on
    //                   widget save/load; read layouts directly.
    const configuredDisplay = widget?.configuration?.display;
    const configuredDisplayHid = typeof configuredDisplay === 'string'
        ? configuredDisplay
        : (configuredDisplay && typeof configuredDisplay === 'object'
            ? String((configuredDisplay as { _hid?: unknown })._hid ?? '')
            : '');
    const embeddedLayouts = configuredDisplay && typeof configuredDisplay === 'object'
        ? (configuredDisplay as { layouts?: typeof ambientLayouts }).layouts
        : undefined;
    // Skip the fetch when we already have the populated object's layouts.
    const { data: fetchedDisplay } = useConfiguration<IDisplay>(
        configuredDisplayHid && !embeddedLayouts
            ? `/displays/${configuredDisplayHid}`
            : undefined,
    );
    const configuredLayouts = embeddedLayouts ?? fetchedDisplay?.layouts;
    const layouts = configuredLayouts ?? ambientLayouts;
    const labelMode = resolveDisplayLabel(widget, display);

    useEffect(() => {
        if (value && typeof value !== 'string' && value !== reference) setReference(value);
    }, [value, setReference, reference]);

    useEffect(() => {
        if (content && content !== reference) setReference(content);
    }, [content, setReference, reference]);

    const hasValue = !!value;

    // The stored reference points to a record that no longer exists (404):
    // say so in place instead of showing the loading skeleton forever.
    if (hasValue && !reference && isNotFoundError(contentError)) {
        return (
            <div>
                <HtmlComment text="Display Widget: FieldReferenceContent " />
                <FieldDisplayLabel field={field} hasValue={hasValue} mode={labelMode}>
                    <Typography variant="body2" color="warning.main"><T>The referenced record no longer exists.</T></Typography>
                </FieldDisplayLabel>
            </div>
        );
    }

    if (hasValue && (!entity || !reference)) {
        return <Skeleton width="100%" height={140} />;
    }

    return (
        <div>
            <HtmlComment text="Display Widget: FieldReferenceContent " />
            <FieldDisplayLabel field={field} hasValue={hasValue} mode={labelMode}>
                {hasValue && entity && reference && (
                    <DisplayFieldsLayer
                        schema={entity.fields as ISchema}
                        values={reference}
                        layouts={layouts}
                        // Don't restrict by `field._hid` here: when the
                        // chosen Display is being used to render the
                        // referenced content, the display's *main*
                        // layout (the entry with no `for`) is what
                        // governs which fields show. Passing the host
                        // field's hid as `layoutElementId` makes the
                        // Layout matcher look for a per-element config
                        // that doesn't exist, fall through, and render
                        // every entity field — the bug you saw with
                        // "Website Reference Display" dumping the full
                        // schema instead of its two configured slots.
                        layoutElementId={undefined}
                    />
                )}
            </FieldDisplayLabel>
        </div>
    );
}

// Renders the referenced document through a Display layout — not a value that
// fits a single line. See `rendersDocument` in the display-widget registry.
FieldReferenceContent.rendersDocument = true;

export default FieldReferenceContent;
