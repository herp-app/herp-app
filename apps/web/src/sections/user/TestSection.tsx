import { Box, Button, Chip, Grow } from "@mui/material"
import * as Y from 'yjs'
import { SocketIOProvider } from 'y-socket.io'
import React, { useEffect, useRef, useState } from "react"
import Config from "../../Config"
import { useBackendState } from "./test/TestContext"
import UserAvatar from "../../components/user/UserAvatar"
import { useRefreshToken } from "../../components/user/Login"


const TestSection = () => {
    const [state, awareness, dispatch] = useBackendState({count: 80});
    const refreshToken = useRefreshToken();


    return <Box display={"flex"}>
        <Box>
            <Button onClick={() => refreshToken()}>Refresh</Button>
        </Box>
        <Box>
            {awareness.map(({user}) => <React.Fragment key={user.email}>
                <Grow in={true}>
                    <Chip avatar={<UserAvatar user={user} />} label={user.realName} />
                </Grow>
            </React.Fragment>)}
        </Box>
        <Box>
            <Box>
                Count from state: {state.count}<br />
                <Button
                    onClick={() => {
                        dispatch({type: "COUNT_UP"});
                    }}
                > Count up</Button>
                <Button
                    onClick={() => {
                        dispatch({type: "COUNT_DOWN"});
                    }}
                > Count down</Button>
            </Box>
        </Box>
    </Box>
}

export default TestSection;
