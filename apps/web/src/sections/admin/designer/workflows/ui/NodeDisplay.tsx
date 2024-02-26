import { Box, Icon, Typography, styled } from "@mui/material"
import { NodeType } from "../nodes/NodeRegistry";
import colorMapping from "../utils/colorMapping";
import { Handle } from "reactflow";
import { grey } from "@mui/material/colors";
import T from "../../../../../components/translation/Translation";
import ErrorIcon from '@mui/icons-material/Error';

export type NodeDisplayProps = {
    size?: "small" | "large";
    nodeType: NodeType;
    selected?: boolean;
    children?: React.ReactNode;
    onClick?: (e: React.MouseEvent) => void;    
}

const NodeContainer = styled(Box, {
    shouldForwardProp: (prop) => (prop !== 'size' && prop !== 'nodeType' && prop !== 'selected'),
  })<NodeDisplayProps>(({ size, theme, nodeType, selected }) => ({
    borderRadius: theme.spacing(1),
    padding: theme.spacing(2),
    background: colorMapping(nodeType, theme),
    width: "100%",

    ...(selected && {
        boxShadow: `5px 5px 15px ${theme.palette.mode === "dark" ? grey[600] : grey[400]}`,
    }),

    // Special design for node type add
    ...(nodeType === NodeType.add && {
        borderRadius: theme.spacing(1),
        padding: theme.spacing(2),
        borderColor: colorMapping(NodeType.add, theme),
        borderWidth: 2,
        borderStyle: "dashed",
        background: "none",
    }),

    ...(size === "small" && {
        display: "flex",
        alignItems: "center",
        padding: theme.spacing(1),
        "&:nth-of-type(2)": {
            flexGrow: 1,
            paddingLeft: theme.spacing(2),
        } 
    }),

  }));


export default function NodeDisplay(props: NodeDisplayProps) {
    const {size, nodeType, children, onClick, selected} = props;

    return <NodeContainer 
        size={size} 
        nodeType={nodeType} 
        onClick={onClick}
        selected={selected}
    >
        {children}
    </NodeContainer>
}


type NodeDisplayIconProps = {
    icon?: string
}
export function NodeDisplayIcon(props: NodeDisplayIconProps) {
    const {icon} = props;

    return <Box>
        <Icon>{icon ? icon : "adjust"}</Icon>
    </Box>
}


type NodeDisplayTextProps = {
    children?: React.ReactNode;
    label: string;
}
export function NodeDisplayText(props: NodeDisplayTextProps) {
    const {children, label} = props;

    return <Box>
        {label && <Typography>{label}</Typography>}
        {children}
    </Box>
}

type NodeDisplayErrorProps = {
    errorText?: string;
}
export function NodeDisplayError(props: NodeDisplayErrorProps) {
    const {errorText} = props;

    if (!errorText) {
        return null;
    }

    return <>
        {/* Icon */}
        <Box
            sx={{
                position: "absolute",
                top: -12,
                right: -12,
            }}
        >
            <ErrorIcon color="error" />
        </Box>
        {/* TEXT */}
        <Box sx={{
            position: "absolute",
            bottom: -20,
        }}>
            <Typography color="error" variant="caption"><T>{errorText}</T></Typography>
        </Box>
    </>
}

type NodeDisplayHandleProps = {
    nodeType: NodeType;
}
const NodeDisplayHandle = styled(Handle, {
    shouldForwardProp: (prop) => (prop !== 'nodeType'),
  })<NodeDisplayHandleProps>(({ theme, nodeType }) => ({
    borderRadius: "50%",
    width: theme.spacing(1.5),
    height: theme.spacing(1.5),
    background: colorMapping(nodeType, theme),
}));

export {NodeDisplayHandle};
