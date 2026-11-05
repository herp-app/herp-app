import type { DisplayLabelMode, IFieldsDisplayWidgetProps, IFieldString, IFieldWidget, IValues } from 'herp-types';
import { hidType, parseContentType } from 'herp-types';
import { Link } from '@mui/material';
import HtmlComment from '../../../../utils/HtmlComment';
import { getLabel } from '../../../../utils/helper';
import useConfiguration from '../../../../utils/useConfiguration';
import { FieldDisplayLabel, resolveDisplayLabel } from '../FieldDisplayLabel';
import useTabNavigate from '../../../../app/tabs/useTabNavigate';

/**
 * @file Display widget `FieldStringContentLink`: a string holding a content hid, shown as a link to
 * the record.
 */

interface IFieldStringContentLinkConfiguration extends IValues {
    displayLabel?: DisplayLabelMode;
}

/**
 * System display widget for a string field that holds a polymorphic content hid
 * (e.g. `Content__masterdata__customers.<oid>`). Renders the referenced content
 * as a clickable link that opens it — bundle + entity are derived from the hid
 * prefix, so it works for any content type (used e.g. by the version `parent`
 * column to jump to the changed document).
 *
 * The label is resolved by fetching the content (same per-item, React-Query-
 * cached pattern as reference widgets); the document arrives with the label
 * the API resolved from the entity's `defaultReferenceLabel` template
 * (`_label`), which `getLabel` prefers over its title/label/name heuristic.
 * In bounded "latest N" views the request count is capped by the view limit;
 * the hid is the graceful fallback while loading or when the content can't be
 * resolved.
 */
function FieldStringContentLink(props: IFieldsDisplayWidgetProps<string, IFieldString, IFieldWidget<IFieldStringContentLinkConfiguration>>) {
    const { value, field, display, widget } = props;
    const { goToContent } = useTabNavigate();
    const labelMode = resolveDisplayLabel(widget, display);
    const hid = value ? String(value) : '';

    // Parse the polymorphic hid prefix: `Content__<bundle>__<entity>.<oid>`. A value without an id
    // part has no hid type, so it is no content hid.
    const ref = parseContentType(hidType(hid));
    const isContent = ref !== undefined;
    const contentUrl = ref ? `/content/${ref.bundle}/${ref.entity}/${hid}` : undefined;

    const { data: content } = useConfiguration<IValues>(contentUrl, { staleTime: 1000 * 60 * 5 });

    const linkText = content ? (getLabel(content) || hid) : hid;

    return (
        <div>
            <HtmlComment text="Display Widget: FieldStringContentLink " />
            <FieldDisplayLabel field={field} hasValue={!!hid} mode={labelMode}>
                {hid && (isContent
                    ? <Link
                        component="button"
                        type="button"
                        underline="hover"
                        sx={{ textAlign: 'left', cursor: 'pointer' }}
                        onClick={(e) => { e.stopPropagation(); void goToContent(hid); }}
                    >
                        {linkText}
                    </Link>
                    : hid)}
            </FieldDisplayLabel>
        </div>
    );
}

export default FieldStringContentLink;
