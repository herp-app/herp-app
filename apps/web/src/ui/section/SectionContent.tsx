import { styled } from "@mui/material/styles";
import { Box } from "@mui/material";
import React from "react";

const Wrapper = styled(Box)(({theme}) => ({
    width: "100%",
    overflowY: "auto",
    overflowX: "hidden",
}));

const WrapperBox = styled(Box)(({theme}) => ({
    padding: theme.spacing(2),
    height: "100%",
}));

type Props = {
    children: React.ReactNode;
}

export default function SectionContent (props: Props) {
    const { children } = props;

    return <Wrapper flexGrow={1}>
        <WrapperBox>
            {children}
        </WrapperBox>
    </Wrapper>
}