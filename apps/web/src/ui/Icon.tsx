import { Icon as MuiIcon } from '@mui/material';
import type { SxProps, Theme } from '@mui/material';
import { styled } from '@mui/material/styles';

const IconStyled = styled(MuiIcon)(({theme})=> ({
    minWidth: theme.spacing(3),
}))

type IconProps = {
    children: string;
    sx?: SxProps<Theme>;
}

const Icon = (props: IconProps) => {
    const {children, sx} = props;

    if (children.includes("fa-")) {
        return <IconStyled className={"fa " + children} sx={sx} />
    }


    return <IconStyled sx={sx}>{children}</IconStyled>;
}

export default Icon;