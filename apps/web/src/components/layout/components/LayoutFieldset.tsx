import type { IconButtonProps } from '@mui/material/IconButton';
import ExpandMoreIcon from '@mui/icons-material/ExpandMore';
import Collapse from '@mui/material/Collapse';
import { styled } from '@mui/material/styles';
import IconButton from '@mui/material/IconButton';
import { Box, Chip, Typography, type TypographyOwnProps } from "@mui/material";
import { useEffect,  useMemo,  useState } from "react";
import T from "../../translation/Translation";
import { useAtomValue, useSetAtom } from "jotai";
import { FormLayoutFormInfoProvider, layoutFormInfoAtom, addPathAtom } from "../LayoutFormInfoContext";
import { useFormState } from "../../forms/formContext/FormContext";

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
    
    const { childrenFieldPath } = useAtomValue(layoutFormInfoAtom);
    const data = useFormState();
    const errors: number = useMemo(() => {
        let errors = 0;
        if (data && data.renderedFields) {
            for (const path of childrenFieldPath) {
                if (data.renderedFields[path] && data.renderedFields[path].error && !data.renderedFields[path].excluded) {
                    errors++;
                }
            }
        }

        return errors;
    }, [data, childrenFieldPath]);



    return <LayoutFieldsetRaw
        _hid=""
        errors={errors}
        collapsed={collapsed}
        label={label}
    >
        {children}
    </LayoutFieldsetRaw>
}

type FieldsetRawProps = {
    errors?: number;
    children: React.ReactNode;
    labelComponent?: TypographyOwnProps["variant"];
    _hid: string;
    label: string;
    collapsed?: boolean;
};
export function LayoutFieldsetRaw(props: FieldsetRawProps) {
    const {errors, collapsed, children, label, labelComponent} = props;
    const [expanded, setExpanded] = useState<boolean>(collapsed !== undefined ? !collapsed : true);
    
    const handleExpandClick = () => {
        setExpanded(exp => !exp);
    }

    useEffect(() => {
        if (errors && errors > 0) {
            setExpanded(true);
        }

    }, [errors, setExpanded]);

    return <Box>
    <Box sx={{display: "flex", alignItems: "center"}}>
        <ExpandMore
                expand={expanded}
                onClick={handleExpandClick}
                aria-expanded={expanded}
                aria-label="show more"
                sx={{flexGrow: 0}}
        >
            <ExpandMoreIcon />
        </ExpandMore>
        <Typography variant={labelComponent ?? "h5"}><T>{label}</T></Typography>
        {!!errors && errors > 0 && <Chip label={errors} size="small" color="error" sx={{ml: 2}} /> }
        <Box sx={{flexGrow: 1}}></Box>
    </Box>
    <Collapse in={expanded} timeout="auto">
        <Box sx={{paddingLeft: 5}}>
            {children}
        </Box>
    </Collapse>
</Box>
}