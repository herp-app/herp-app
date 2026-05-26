import type { SnackbarContentProps } from "@mui/material";
import CssBaseline from '@mui/material/CssBaseline';
import { SnackbarContent } from "@mui/material";
import WarningIcon from '@mui/icons-material/Warning';
import CheckCircleIcon from '@mui/icons-material/CheckCircle';
import ErrorIcon from '@mui/icons-material/Error';
import InfoIcon from '@mui/icons-material/Info';
import { styled } from '@mui/material/styles';
import { Box } from '@mui/system';
import { green, amber } from '@mui/material/colors';


const variantIcon = {
    success: CheckCircleIcon,
    warning: WarningIcon,
    error: ErrorIcon,
    info: InfoIcon,
};


type Props = {
    message: string
    variant: "success" | "error" | "warning" | "info" ;
};

interface MessageBoxContentProps extends SnackbarContentProps {
    boxVariant: Props["variant"];
}


const MessageBoxContent = styled(SnackbarContent, {
    shouldForwardProp: (prop) => prop !== 'boxVariant' 
})<MessageBoxContentProps>(({theme, boxVariant}) => ({
    width: "100%",
    ...(boxVariant === "success" && {backgroundColor: green[600],}),
    ...(boxVariant === "error" && {backgroundColor: theme.palette.error.dark}),
    ...(boxVariant === "info" && {backgroundColor: theme.palette.primary.dark}),
    ...(boxVariant === "warning" && {backgroundColor: amber[700]}),
}));



const MessageBox = (props: Props) => {
    const Icon = variantIcon[props.variant];

    return (
        <>
            <CssBaseline />

            {props.message && <MessageBoxContent
                aria-describedby="client-snackbar"
                boxVariant={props.variant}
                message={
                    <Box id="client-snackbar" sx={{
                        display: 'flex',
                        alignItems: 'center',
                    }}>
                        <Icon sx={{
                            fontSize: 20,
                            opacity: 0.9,
                            marginRight: 1,
                        }} />
                        {props.message}
                    </Box>
                }
            />}
        </>
    );
};

export default MessageBox;