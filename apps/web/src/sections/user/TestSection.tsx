import { Box, Button } from "@mui/material"
import { useRefreshToken } from "../../components/user/Login"


const TestSection = () => {
    const refreshToken = useRefreshToken();


    return <Box display={"flex"}>
        <Box>
            <Button onClick={() => refreshToken()}>Refresh</Button>
        </Box>
    </Box>
}

export default TestSection;
