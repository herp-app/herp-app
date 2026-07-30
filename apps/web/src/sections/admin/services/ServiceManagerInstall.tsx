import { Alert, Button, Card, CardContent, CardHeader, Typography } from "@mui/material";
import T from "../../../components/translation/Translation";
import useConfiguration from "../../../utils/useConfiguration";
import CodeView from "./ServiceCodeView";
import type { IServiceInstallationData, IServiceInstallationResponse } from "herp-types";
import { useState } from "react";
import { LoadingButton } from "@mui/lab";
import axios from "axios";
import Config from "../../../Config";
import { Check, Error } from "@mui/icons-material";


const ServiceManagerInstall = (props: {id: string, onInstalled?: () => void}) => {
    const { id, onInstalled } = props;

    const {data: installationData, isFetching, isError} = useConfiguration<IServiceInstallationData>(`/services/install/${id}`);

    const [installing, setInstalling] = useState(false);
    const [installedData, setInstalledData] = useState<IServiceInstallationResponse>();
    const [installError, setInstallError] = useState<string>();

    const install = async () => {
        setInstalling(true);

        try {
            const installed = await axios.post<IServiceInstallationResponse>(`${Config.backend_uri}/services/install/${id}`);
            setInstallError(undefined);
            setInstalledData(installed.data);
        } catch (e: any) {
            console.log("E", e);
            setInstallError(e.response.data.message);
        }

        setInstalling(false);
    }

    const continueProcess = () => {
        if (onInstalled) {
            onInstalled();
        }
    }
    

    return <Card>
        <CardHeader
            title={<T>Install</T>}
            subheader= {id}
            titleTypographyProps={{
                variant: "h4",
                component: "h2",
            }}
        />
        <CardContent>

            {isFetching && <> Loading Installation data from Service</>}

            {!isFetching && isError && !installedData && <>
                <Alert icon={<Error fontSize="inherit" />} severity="warning">
                    <T>Installation not possible due to server is not reachable.</T>
                </Alert>
            </>}


            {!isFetching && installationData && !installedData && <>
                <CodeView>
                    {JSON.stringify(installationData, undefined, 4)}
                </CodeView>

                <LoadingButton loading={installing} variant="contained" onClick={install}>Install</LoadingButton>
            </>}

            {installError && <>
                <Alert icon={<Error fontSize="inherit" />} severity="error">
                    {installError}
                </Alert>
            </>}

            {installedData && <>
                <Alert icon={<Check fontSize="inherit" />} severity="success">
                    <T>Installed Microservice successfully</T>
                </Alert>
                <Typography>Please note the following data to connect your service. This will not be visible afterwards.</Typography>
                <CodeView>
                    {JSON.stringify(installedData, undefined, 4)}
                </CodeView>
                <Button variant="contained" onClick={continueProcess}>Continue</Button>
            </>}


            

        </CardContent>
    </Card>
}

export default ServiceManagerInstall;