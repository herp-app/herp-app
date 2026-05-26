import { Card, Typography } from "@mui/material";

const CodeView = (props: {children: string}) => {

    return <Card>
        <Typography
            component="code"
            sx={{
                fontFamily: "monospace",
                fontSize: "0.875rem",
                whiteSpace: "pre-wrap",
            }}
        >
            {props.children}
        </Typography>
    </Card>
}

export default CodeView;