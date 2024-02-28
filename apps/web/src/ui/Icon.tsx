import { Icon as MuiIcon } from '@mui/material';
import { styled } from '@mui/material/styles';

const IconStyled = styled(MuiIcon)(({theme})=> ({
    minWidth: theme.spacing(3),
}))

type IconProps = {
    children: string;
}

const Icon = (props: IconProps) => {
    const {children} = props;

    if (children.includes("fa-")) {
        return <IconStyled className={"fa " + children} />
    }


    return <IconStyled>{children}</IconStyled>;
}

export default Icon;