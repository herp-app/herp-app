import ReactMarkdown from 'markdown-to-jsx';
import Typography from '@mui/material/Typography';
import Link from '@mui/material/Link';
import Box, { BoxProps } from '@mui/material/Box';
import { IFieldsDisplayWidgetProps } from '../../IFields';
import { IFieldString } from '../../types/IFieldString';
import T from '../../../translation/Translation';
import HtmlComment from '../../../../utils/HtmlComment';

function MarkdownListItem(props: BoxProps) {
  return <Box component="li" sx={{ mt: 1, typography: 'body1' }} {...props} />;
}

const options = {
  overrides: {
    h1: {
      component: Typography,
      props: {
        gutterBottom: true,
        variant: 'h4',
        component: 'h1',
      },
    },
    h2: {
      component: Typography,
      props: { gutterBottom: true, variant: 'h6', component: 'h2' },
    },
    h3: {
      component: Typography,
      props: { gutterBottom: true, variant: 'subtitle1' },
    },
    h4: {
      component: Typography,
      props: {
        gutterBottom: true,
        variant: 'caption',
        paragraph: true,
      },
    },
    p: {
      component: Typography,
      props: { paragraph: true },
    },
    a: { component: Link },
    li: {
      component: MarkdownListItem,
    },
  },
};

export function MarkdownRenderer(props: any) {
    return <ReactMarkdown options={options} {...props} />;
  }

export default function FieldStringMarkdown(props: IFieldsDisplayWidgetProps<string, IFieldString>) {
    const { field, display } = props;
    const value = props.value ? String(props.value) : "";
    return <div>
        <HtmlComment text="Display Widget: FieldStringMarkdown " />
        {(display.hideLabel !== true || !!value) && <Typography variant="h6" component="h2">
            <T>{field.label}</T>
        </Typography>}
        {value && <MarkdownRenderer>{String(value)}</MarkdownRenderer>}
    </div>;
}