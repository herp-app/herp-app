import type { BoxProps } from '@mui/material/Box';
import type { DisplayLabelMode, IFieldsDisplayWidgetProps, IFieldString, IFieldWidget, IValues } from 'herp-types';
import ReactMarkdown from 'markdown-to-jsx';
import Typography from '@mui/material/Typography';
import Link from '@mui/material/Link';
import Box from '@mui/material/Box';
import HtmlComment from '../../../../utils/HtmlComment';
import { FieldDisplayLabel, resolveDisplayLabel } from '../FieldDisplayLabel';

interface IFieldStringMarkdownConfiguration extends IValues {
    displayLabel?: DisplayLabelMode;
}

function MarkdownListItem(props: BoxProps) {
    return <Box component="li" sx={{ mt: 1, typography: 'body1' }} {...props} />;
}

const options = {
    overrides: {
        h1: { component: Typography, props: { gutterBottom: true, variant: 'h4', component: 'h1' } },
        h2: { component: Typography, props: { gutterBottom: true, variant: 'h6', component: 'h2' } },
        h3: { component: Typography, props: { gutterBottom: true, variant: 'subtitle1' } },
        h4: { component: Typography, props: { gutterBottom: true, variant: 'caption', paragraph: true } },
        p: { component: Typography, props: { paragraph: true } },
        a: { component: Link },
        li: { component: MarkdownListItem },
    },
};

export function MarkdownRenderer(props: any) {
    return <ReactMarkdown options={options} {...props} />;
}

export default function FieldStringMarkdown(props: IFieldsDisplayWidgetProps<string, IFieldString, IFieldWidget<IFieldStringMarkdownConfiguration>>) {
    const { field, display, widget } = props;
    const value = props.value ? String(props.value) : '';
    const labelMode = resolveDisplayLabel(widget, display);

    return (
        <div>
            <HtmlComment text="Display Widget: FieldStringMarkdown " />
            <FieldDisplayLabel field={field} hasValue={!!value} mode={labelMode}>
                {value && <MarkdownRenderer>{value}</MarkdownRenderer>}
            </FieldDisplayLabel>
        </div>
    );
}
