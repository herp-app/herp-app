import { Box, Button } from "@mui/material"
import { useRefreshToken } from "../../components/user/Login"


const TestSection = () => {
    const refreshToken = useRefreshToken();

    // const { document, updateDocument } = useSyncedDocument<MyDocType>({
    //     namespace: "/formCollab", // optional
    //     defaultDocument: {
    //         count: 10,
    //     }
    // });

    // const up = () => {
    //     console.log("up");
    //     updateDocument(doc => {
    //         console.log("Current Doc:", doc);
    //         doc.count++;
    //     })    
    // }

    // const down = () => {
    //     console.log("down");
    //     updateDocument(doc => {
    //         doc.count--;
    //     })    
    // }



    return <Box display={"flex"}>
        <Box>
            <Button onClick={() => refreshToken()}>Refresh</Button>
        </Box>

        <Box>
            Test kack
        </Box>
    </Box>
}

export default TestSection;
