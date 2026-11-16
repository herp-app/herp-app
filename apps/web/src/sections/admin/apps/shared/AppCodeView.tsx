import { Card, Typography } from "@mui/material";

/**
 * @file A card that shows plain text in a monospace font and keeps its line breaks. Used for the
 * output of an app task and for the result of an install.
 */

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