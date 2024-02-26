import { Box } from "@mui/material";
import React from "react";

type Props = {
    children: React.ReactNode;
}

export default function Section (props: Props) {
    const { children } = props;

    return <Box 
        display="flex" 
        flexDirection="column" 
        sx={{
            width: "100%",
            height: "100%",
        }}>
        {children}
    </Box>
}