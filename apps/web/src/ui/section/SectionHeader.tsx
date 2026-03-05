import { Box } from "@mui/material";
import { Typography } from "@mui/material";
import React, { useEffect, useRef } from "react"
import MenuBreadcrumb from "../../components/menus/MenuBreadcrumb";
import { styled } from "@mui/material/styles";

const HeaderRoot = styled("div")(({theme}) => ({
    width: "100%",
    padding: theme.spacing(2),
    paddingTop: theme.spacing(1.5),
    paddingBottom: theme.spacing(1.5),
    background: theme.palette.background.default,
    borderBottom: "1px solid",
    borderBottomColor: theme.palette.divider,
}))

type Props = {
    title: string;
    subtitle?: string;
    actions?: React.ReactNode;
    actionsLeft?: React.ReactNode;
}

export default function SectionHeader (props: Props) {
    const { title, subtitle, actions, actionsLeft } = props;

    return <HeaderRoot>
        <MenuBreadcrumb />

        <Box display="flex">
            <Box flexGrow={1} display="flex" alignItems="center" gap={1}>
                <Box>
                    <Typography variant="h4" component="h1" sx={{fontSize: "1.75rem"}}>
                        {title}
                    </Typography>
                    {subtitle && <Typography variant="subtitle2" gutterBottom>
                        {subtitle}
                    </Typography>}
                </Box>
                {actionsLeft}
            </Box>
            <Box display="flex" alignSelf="flex-end">
                <PortalSpace />
                {actions}
            </Box>
        </Box>
    </HeaderRoot>
}

function PortalSpace () {
    const ref = useRef<HTMLDivElement>(null);
    const elem = document.getElementById("section-header-actions");

    useEffect(() => {
        
        if (ref.current && elem) {
            ref.current.appendChild(elem);
        }

        return () => {
            if (elem) {
                document.body.appendChild(elem);
            }
        }
    })


    return <div ref={ref}></div>;
}