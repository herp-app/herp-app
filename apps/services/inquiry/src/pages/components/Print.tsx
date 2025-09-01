import { Button } from "@mui/material";

type Props = {
    contentId: string;
}

export default function Print(props: Props) {
    const { contentId } = props;

    return <Button 
        color="primary" 
        variant="outlined"
        onClick={() => {
            if (window) {
                window.open(`/print?contentId=${contentId}`, "_blank");
            }
        }}
        sx={{
            position: "relative",
        }}
    >
        Drucken
    </Button>
    

}