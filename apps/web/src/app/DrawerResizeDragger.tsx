import { styled } from '@mui/material/styles';
import { Box } from '@mui/system';
import { useRef } from 'react';
import { useDrag } from 'react-use-gesture'

type Props = {
    onChange?: (newWidth: number) => void,
    drawerWidth: number,
    className?: string,
    position: "left" | "right" 
}

function DrawerResizeDraggerUnstyled(props: Props) {
    const { drawerWidth, onChange, className, position } = props;
    const startWidth = useRef<number>();

    const bind = useDrag(({ first, down, movement: [mx, my] }) => {
        if (first) {
            startWidth.current = drawerWidth;
        }
        if (down && startWidth.current && onChange) {
            onChange(startWidth.current + mx * (position === "left" ? -1 : 1));
        }
    });

    return <Box {...bind()} className={className} />;
}

const DrawerResizeDragger = styled(DrawerResizeDraggerUnstyled)<Props>(({theme, position}) => ({
        width: 5,
        cursor: 'ew-resize',
        padding: '4px 0 0',
        borderTop: 0,
        position: 'absolute',
        height: "100%",
        zIndex: 100,
        backgroundColor: 'rgba(255,255,255,0)',
        borderColor: 'rgba(255,255,255,0)',
        '&:hover': {
            borderColor: theme.palette.info.light,
        },
        ...(position === "left" && {
            left: 0,
            borderLeftWidth: 1,
            borderLeftStyle: "solid",
        }),
        ...(position !== "left" && {
            right: 0,
            borderRightWidth: 1,
            borderRightStyle: "solid",
        }),
}))

export default DrawerResizeDragger; 