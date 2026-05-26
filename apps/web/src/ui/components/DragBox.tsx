import type { BoxProps } from "@mui/material";
import { Box } from "@mui/material";
import { styled } from '@mui/material/styles';
import { grey } from "@mui/material/colors";

const DragBar = styled(Box)<BoxProps>(({theme}) => ({
    background: theme.palette.mode === "dark" ? grey[600] : grey[400],
    height: 5,
    borderRadius: 5,
    width: "50%"
}));

export default function DragBox() {
    return <DragBar />;
};