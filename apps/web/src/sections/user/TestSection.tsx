import { Box, Button } from "@mui/material"
import { useRefreshToken } from "../../components/user/Login"
import { Manager, Socket } from "socket.io-client";
import Config from "../../Config";
import { useEffect } from "react";
import hmacSH256 from "crypto-js/hmac-sha256";
import Base64 from 'crypto-js/enc-base64';


const manager = new Manager(Config.wss_uri, {
    reconnectionDelayMax: 10000,
});

const signature = (namespace: string): string => {
    const authKey = "660d1fd6d48db9d97965e632";
    const authSecret = "nsfdtXPnuBT6";  

    // Form the signing string from the request data
    const signingString = `(request-target): ${namespace}\n}`;
    
    // Generate a signature using the same method the client would use
    const hmac = hmacSH256(signingString, authSecret);
    const signature = Base64.stringify(hmac);

    return `Signature keyId="${authKey}",algorithm="hmac-sha256",headers="(request-target) host",signature="${signature}"`;
}

const nsp = "/formCollaboration/Form.6203d44d4efcdc90e770f99f__Content__ordermanagement__calculationMargin.6305f6249c55a07d4ed34045";
const connection = manager.socket(nsp, { 
    auth: {
        signature: signature(nsp),
    }
});




const TestSection = () => {
    const refreshToken = useRefreshToken();

    console.log("Socket", connection);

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

    useEffect(() => {
        const handlePatch = () => {
            console.log("OJ");
        };

        connection.emit("document-default", {test: "Hello World!"});
    
        connection.on("document-patch", handlePatch);
        
        return () => {
            connection.off("document-patch", handlePatch);

        }
    }, [])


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
