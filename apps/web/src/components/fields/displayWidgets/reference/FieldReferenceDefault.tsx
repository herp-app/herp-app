import type { DisplayLabelMode, FieldDisplayVariant, IFieldReference, IFieldsDisplayWidgetProps, IFieldWidget, IValues } from 'herp-types';
import { CONTENT_TYPE_ROOT, parseContentType, typeFamilyOf } from 'herp-types';
import { ContextMenu, Icon, ListItemIcon, ListItemText, MenuItem, Skeleton, Text } from 'herp-ui';
import { useMemo } from 'react';
import { has } from 'lodash';
import { getHid } from '../../../../utils/helper';
import HtmlComment from '../../../../utils/HtmlComment';
import getRestPath from '../../../../utils/getRestPath';
import useConfiguration from '../../../../utils/useConfiguration';
import { FieldDisplayLabel, resolveDisplayLabel } from '../FieldDisplayLabel';
import { derivePopulatePaths, withPopulate } from '../../../../utils/referenceTemplate';
import { effectiveLabelTemplate, resolveReferenceLabel, useEntityReferenceLabel } from '../../../../utils/useReferenceLabel';
import { useMergedDataContext } from '../../../../app/dataContext/DataContext';
import useTabNavigate from '../../../../app/tabs/useTabNavigate';
import { useT } from '../../../translation/Translation';

/**
 * @file Default display widget of a reference field: the referenced document's label, from the
 * populated value or a fetch of the document. A reference to a record offers "Open in new tab" /
 * "Open in split" on a right-click on its label (kit ContextMenu, handover 10.12).
 */

interface IFieldReferenceDefaultWidgetConfiguration extends IValues {
    displayLabel?: DisplayLabelMode;
    labelField?: string;
    variant?: FieldDisplayVariant;
    /** Optional herp-expressions template authored in the widget config.
     *  When set and resolvable, replaces the `labelField` lookup with the
     *  resolved string. Pills reference the linked entity's fields under
     *  the `field` context key (e.g. `{{context(field:./name;)}}`). */
    template?: string;
}

function FieldReferenceDefault(props: IFieldsDisplayWidgetProps<string | IValues, IFieldReference, IFieldWidget<IFieldReferenceDefaultWidgetConfiguration>>) {
    const { value, field, display, widget } = props;
    const variant = widget?.configuration?.variant ? widget.configuration.variant : 'default';
    const effectiveVariant = variant === 'default' ? 'body1' : variant;
    const labelMode = resolveDisplayLabel(widget, display);

    // Label template: the widget's own, else the referenced entity's
    // `defaultReferenceLabel`. Resolved before the fetch, because the reference
    // chains it walks (`referencedContent:/a/b`) decide what has to be
    // populated for the nested paths to resolve.
    // An empty field labels nothing: no entity read for it.
    const entityTemplate = useEntityReferenceLabel(value ? field.reference.type : undefined);
    const template = effectiveLabelTemplate(widget?.configuration?.template, entityTemplate);
    const templatePopulate = derivePopulatePaths(template);

    // A value populated by the list request (an object carrying its hid and
    // every path the template walks) is the content — no fetch of its own.
    const embedded = value && typeof value === 'object' && '_hid' in value
        && templatePopulate.every((path) => has(value, path))
        ? value as IValues
        : undefined;

    let contentUrl: string | undefined;
    if (value && !embedded) {
        if (typeFamilyOf(field.reference.type) === CONTENT_TYPE_ROOT) {
            const referenceRef = parseContentType(field.reference.type);
            contentUrl = referenceRef
                ? withPopulate(`/content/${referenceRef.bundle}/${referenceRef.entity}/${getHid(value)}`, templatePopulate)
                : undefined;
        } else {
            // A reference to a config type, like Entity, Bundle, View, Form or AssetType.
            // Fetch it from its config endpoint (getRestPath) so the label shows
            // instead of a blank. Configs carry a `label`. A type that no
            // endpoint serves by hid has nothing to fetch.
            const fetchPath = getRestPath(field.reference.type);
            contentUrl = fetchPath ? `${fetchPath}/${getHid(value)}` : undefined;
        }
    }

    const { data: fetched, isLoading } = useConfiguration<IValues>(contentUrl, { staleTime: 1000 * 60 * 5 });
    const content = embedded ?? fetched;

    const { data: contextData } = useMergedDataContext();

    const referenceLabel = useMemo(
        () => resolveReferenceLabel({
            content,
            widgetTemplate: widget?.configuration?.template,
            labelField: widget?.configuration?.labelField,
            entityTemplate,
            contextData,
        }),
        [content, widget?.configuration?.template, widget?.configuration?.labelField, entityTemplate, contextData],
    );

    const hasValue = !!value && !!referenceLabel;
    const t = useT();
    const { goToContent } = useTabNavigate();
    // Only a record opens in a tab; a reference to a configuration (an entity, a view …) does not.
    const recordHid = value && typeFamilyOf(field.reference.type) === CONTENT_TYPE_ROOT ? getHid(value) : '';

    // Only for a request on its way: a query without a path stays `isLoading` for good.
    if (contentUrl && isLoading) {
        return <Skeleton variant="circular" width={40} height={40} />;
    }

    return (
        <div>
            <HtmlComment text="Display Widget: FieldReferenceDefault " />
            <FieldDisplayLabel
                field={field}
                hasValue={hasValue}
                mode={labelMode}
                inlineVariant={effectiveVariant}
            >
                <ContextMenu
                    disabled={!recordHid}
                    menuLabel={String(referenceLabel)}
                    menu={<>
                        <MenuItem onClick={() => { void goToContent(recordHid, { target: 'newTab' }); }}>
                            <ListItemIcon><Icon name="open_in_new" size="md" /></ListItemIcon>
                            <ListItemText>{t('Open in new tab')}</ListItemText>
                        </MenuItem>
                        <MenuItem onClick={() => { void goToContent(recordHid, { target: 'newPane' }); }}>
                            <ListItemIcon><Icon name="vertical_split" size="md" /></ListItemIcon>
                            <ListItemText>{t('Open in split')}</ListItemText>
                        </MenuItem>
                    </>}
                >
                    <Text variant={effectiveVariant} component="span">
                        {String(referenceLabel)}
                    </Text>
                </ContextMenu>
            </FieldDisplayLabel>
        </div>
    );
}

export default FieldReferenceDefault;
