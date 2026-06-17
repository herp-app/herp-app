import type { IconButtonProps } from '@mui/material/IconButton';
import type { FieldsetVariant } from 'herp-types';
import ExpandMoreIcon from '@mui/icons-material/ExpandMore';
import Collapse from '@mui/material/Collapse';
import { styled } from '@mui/material/styles';
import IconButton from '@mui/material/IconButton';
import { Box, Card, CardContent, Typography, type TypographyOwnProps } from "@mui/material";
import { useState } from "react";
import Icon from "../../../ui/Icon";
import T from "../../translation/Translation";
import { useAtomValue, useSetAtom } from "jotai";
import { FormLayoutFormInfoProvider, layoutElementMetaAtom, addPathAtom } from "../LayoutFormInfoContext";

interface ExpandMoreProps extends IconButtonProps {
    expand: boolean;
  }
  
  const ExpandMore = styled((props: ExpandMoreProps) => {
    const { expand, ...other } = props;
    return <IconButton {...other} />;
  })(({ theme, expand }) => ({
    transform: !expand ? 'rotate(0deg)' : 'rotate(180deg)',
    marginLeft: 'auto',
    transition: theme.transitions.create('transform', {
      duration: theme.transitions.duration.shortest,
    }),
  }));


type Props = {
    children: React.ReactNode;
    _hid: string;
    label: string;
    collapsed?: boolean;
};

export default function LayoutFieldset(props: Props) {

    const parentAddPath = useSetAtom(addPathAtom);

    return <FormLayoutFormInfoProvider onDispatch={(action) => {
        if (action.type === "ADD_PATH") setTimeout(() => parentAddPath(action.pathId), 10);
    }}>
        <Fieldset {...props} />
    </FormLayoutFormInfoProvider>
}

function Fieldset(props: Props) {
    const {children, label, collapsed} = props;

    const meta = useAtomValue(layoutElementMetaAtom);

    return <LayoutFieldsetRaw
        _hid=""
        badge={meta.badge}
        collapsed={collapsed}
        label={label}
    >
        {children}
    </LayoutFieldsetRaw>
}

type FieldsetRawProps = {
    badge?: React.ReactNode;
    children: React.ReactNode;
    _hid: string;
    label: string;
    /** Visual wrapper. Default "section". */
    variant?: FieldsetVariant;
    /** Typography variant for the label. Default "h5". */
    labelVariant?: TypographyOwnProps["variant"];
    /** Show an expand/collapse toggle. Default true. */
    collapsible?: boolean;
    /** Initial open state when collapsible. Default true. */
    defaultOpen?: boolean;
    /** Custom toggle icon (name) for the expanded state. Replaces the chevron;
     *  when set, the icon is swapped by state instead of rotated. */
    iconExpanded?: string;
    /** Custom toggle icon (name) for the collapsed state. */
    iconCollapsed?: string;
    /** Hide the toggle icon entirely. The header label stays clickable so the
     *  section can still be expanded/collapsed. Default false. */
    hideToggleIcon?: boolean;
    /** @deprecated legacy collapse-element prop — `defaultOpen = !collapsed`. */
    collapsed?: boolean;
    /** @deprecated legacy alias for `labelVariant`. */
    labelComponent?: TypographyOwnProps["variant"];
};

export function LayoutFieldsetRaw(props: FieldsetRawProps) {
    const { badge, children, label } = props;
    const variant = props.variant ?? "section";
    const labelVariant = props.labelVariant ?? props.labelComponent ?? "h5";
    const collapsible = props.collapsible ?? true;
    // Legacy `collapsed` maps to the inverse initial-open state.
    const defaultOpen = props.defaultOpen ?? (props.collapsed !== undefined ? !props.collapsed : true);

    const [expanded, setExpanded] = useState<boolean>(defaultOpen);
    const handleExpandClick = () => setExpanded(exp => !exp);

    const showToggleIcon = collapsible && !props.hideToggleIcon;
    // When the icon is hidden but the section is collapsible, the label itself
    // toggles so there is still a way to expand/collapse.
    const labelToggles = collapsible && props.hideToggleIcon;

    // Both icons set → swap by state (no rotation). Only one (or none) set →
    // use that single icon (or the default chevron) and ROTATE it like the
    // chevron, since there's no distinct closed/open glyph to swap to.
    const bothIcons = !!(props.iconExpanded && props.iconCollapsed);
    const singleIcon = bothIcons ? undefined : (props.iconExpanded || props.iconCollapsed);

    const toggle = showToggleIcon ? (
        bothIcons ? (
            <IconButton
                onClick={handleExpandClick}
                aria-expanded={expanded}
                aria-label="show more"
                size="small"
                sx={{ flexGrow: 0 }}
            >
                <Icon>{expanded ? props.iconExpanded! : props.iconCollapsed!}</Icon>
            </IconButton>
        ) : (
            <ExpandMore
                expand={expanded}
                onClick={handleExpandClick}
                aria-expanded={expanded}
                aria-label="show more"
                sx={{ flexGrow: 0 }}
            >
                {singleIcon ? <Icon>{singleIcon}</Icon> : <ExpandMoreIcon />}
            </ExpandMore>
        )
    ) : null;

    const labelNode = (
        <Typography
            variant={labelVariant}
            component="span"
            onClick={labelToggles ? handleExpandClick : undefined}
            sx={labelToggles ? { cursor: 'pointer' } : undefined}
        ><T>{label}</T></Typography>
    );
    // When collapsible, wrap content in a Collapse; otherwise render directly.
    const body = collapsible ? <Collapse in={expanded} timeout="auto">{children}</Collapse> : <>{children}</>;

    if (variant === "card") {
        return <Card variant="outlined">
            <CardContent>
                <Box sx={{ display: "flex", alignItems: "center" }}>
                    {toggle}
                    {labelNode}
                    {badge}
                    <Box sx={{ flexGrow: 1 }} />
                </Box>
                <Box sx={{ mt: 1 }}>{body}</Box>
            </CardContent>
        </Card>;
    }

    if (variant === "bordered") {
        return <Box component="fieldset" sx={{
            border: "1px solid", borderColor: "divider", borderRadius: 1,
            px: 2, pb: 1, pt: 0, m: 0, minWidth: 0,
        }}>
            <Box component="legend" sx={{ px: 0.5, display: "flex", alignItems: "center", gap: 0.5 }}>
                {toggle}
                {labelNode}
                {badge}
            </Box>
            {body}
        </Box>;
    }

    // section (default): header row + indented content
    return <Box>
        <Box sx={{ display: "flex", alignItems: "center" }}>
            {toggle}
            {labelNode}
            {badge}
            <Box sx={{ flexGrow: 1 }} />
        </Box>
        <Box sx={{ paddingLeft: 5 }}>{body}</Box>
    </Box>;
}