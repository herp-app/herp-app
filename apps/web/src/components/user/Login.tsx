import type { IUser } from "herp-types";
import React, { memo, useCallback, useEffect, useMemo, useRef } from "react";
import axios from "axios";
import Button from '@mui/material/Button';
import CssBaseline from '@mui/material/CssBaseline';
import FormControl from '@mui/material/FormControl';
import FormControlLabel from '@mui/material/FormControlLabel';
import Checkbox from '@mui/material/Checkbox';
import Input from '@mui/material/Input';
import InputLabel from '@mui/material/InputLabel';
import PaperMui from '@mui/material/Paper';
import Typography from '@mui/material/Typography';
import { Box, CircularProgress} from "@mui/material";
//@ts-ignore
import logo from '../../assets/logo-wt.svg';
import Config from "../../Config";
import MessageBox from "../../ui/MessageBox";
import { useAtomValue, useSetAtom } from "jotai";
import { userAtom, authenticatedAtom, loginAtom, logoutAtom, setUserInfoAtom } from "./UserContext";
import {styled} from "@mui/material/styles"
import Bowser from "bowser"
import { initialAuthPromise, login, offTokenInvalidListener, offTokenRefreshListener, onTokenInvalidListener, onTokenRefreshListener } from "../../utils/tokenManager";
import { prefetchConfiguration } from "../../utils/useConfiguration";
import { QUIET_FORBIDDEN } from "../../utils/quietStatuses";
import { BUNDLE_LIST_PATH } from "../../utils/bundleDirectory";

/**
 * @file The login gate: it waits for the first token refresh, shows the sign-in form without a
 * session, loads the user info with one and then prefetches the menus, the personas and the bundle
 * list. Signed in, it renders the app.
 */

export interface IApiError {
    statusCode: number;
    error: string;
    message: string;
}

const Main = styled('main')(({theme}) => ({
    width: 'auto',
    display: 'flex', 
    marginLeft: theme.spacing(3),
    marginRight: theme.spacing(3),
    height: "100vh",
    justifyContent: "center",
    alignItems: "center",
}));

const Paper = styled(PaperMui)(({theme}) => ({
    marginTop: theme.spacing(8),
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    padding: theme.spacing(2, 3, 3),
}));

const Form = styled("form")(({theme}) => ({
    marginTop: theme.spacing(1),
}));


const Login = ({ children }: { children: React.ReactNode }) => {
    const user = useAtomValue(userAtom);
    const authenticated = useAtomValue(authenticatedAtom);
    const doLogin = useSetAtom(loginAtom);
    const doLogout = useSetAtom(logoutAtom);
    const setUserInfo = useSetAtom(setUserInfoAtom);
    const userDataLoading = useRef(false);
    const [initialAuthResolved, setInitialAuthResolved] = React.useState(false);

    React.useEffect(() => {
        let cancelled = false;
        initialAuthPromise.finally(() => { if (!cancelled) setInitialAuthResolved(true); });
        return () => { cancelled = true; };
    }, []);

    const loadUserData = useCallback(async () => {
        if (!user._hid && !userDataLoading.current) {
            userDataLoading.current = true;
            // Fetch User Info
            try {
                const userInfo = await axios.get<{ user: IUser; adminMode?: boolean }>(Config.backend_uri + '/users/info', {});
                if (userInfo.status === 200) {
                    setUserInfo({ user: userInfo.data.user, adminMode: userInfo.data.adminMode });
                    // The translations gate the whole tree below; menus and
                    // personas would otherwise only start loading after it.
                    // Same query keys as the consumers, so they hit the cache.
                    void prefetchConfiguration("/menus");
                    void prefetchConfiguration("/personas");
                    // Views and forms wait for the bundle list to build content paths with
                    // the bundle name. A role without Bundle:read gets a quiet 403.
                    void prefetchConfiguration(BUNDLE_LIST_PATH, QUIET_FORBIDDEN);
                }

                userDataLoading.current = false;
            } catch {
                doLogout("session-expired");
                userDataLoading.current = false;
            }  

        }
    }, [user._hid, setUserInfo, doLogout]);

    useEffect(() => {
        const onRefresh = () => {
            if (!authenticated) {
                doLogin();
            }

            if (!user._hid) {
                loadUserData();
            }
        }
        const onInvalid = () => {
            // Not a deliberate sign-out — keep the workspace so the user only has
            // to sign back in instead of rebuilding their tabs.
            doLogout("session-expired");
        }

        onTokenRefreshListener(onRefresh);
        onTokenInvalidListener(onInvalid);
        
        return () => {
            offTokenRefreshListener(onRefresh);
            offTokenInvalidListener(onInvalid);
        }
    }, [doLogin, doLogout, loadUserData, authenticated, user._hid]);

    // Memoized children to prevent rerender
    const memoizedChildren = useMemo(() => children, [children]);

    const spinner = (
        <CircularProgress size={48} sx={{
            position: 'absolute',
            top: '50%',
            left: '50%',
            marginTop: "-12px",
            marginLeft: "-12px",
        }} />
    );

    // Initial token-refresh in flight — don't flash the LoginForm before we know if the user is signed in.
    if (!initialAuthResolved) {
        return spinner;
    }

    if (user._hid && authenticated) {
        return <>{memoizedChildren}</>;
    }

    if (!authenticated) {
        return <LoginForm />
    }

    // Authenticated but user data still loading
    return spinner;
};

export default memo(Login);

function LoginForm() {
    const doLogin = useSetAtom(loginAtom);
    const [fieldValues, setFieldValues] = React.useState({email: "", password: "", remember: false});
    const [isLoading, setIsLoading] = React.useState(false);
    const initialErrorMessage: IApiError = {statusCode: 0, error: "", message: ""}
    const [errorMessage, setErrorMessage] = React.useState(initialErrorMessage);

    const formSubmit = async (e: React.ChangeEvent<HTMLFormElement>) => {
        e.preventDefault();
        setIsLoading(true);
        const browser = Bowser.parse(window.navigator.userAgent);
        
        try {
            const onSuccess = (token: string) => {
                doLogin();
                setErrorMessage({statusCode: 0, error: "", message: ""});
                setIsLoading(false);
                // One-shot: without this every attempt would leave another
                // listener behind, all firing on later token refreshes.
                offTokenRefreshListener(onSuccess);
            };

            onTokenRefreshListener(onSuccess);
            await login({
                email: fieldValues.email,
                password: fieldValues.password,
                remember: fieldValues.remember,
                deviceName: `${browser.platform.vendor} ${browser.platform.type} - ${browser.os.name} ${browser.os.version} - ${browser.browser.name} ${browser.browser.version}`,
            });
        } catch (e: unknown) {
            setIsLoading(false);
            if (axios.isAxiosError(e))  {
                if (e.response?.status === 401) {
                    setErrorMessage({statusCode: 401, error: "", message: "Failed to authenticate"});
                    return;
                }

                if (e.response?.data?.message) {
                    setErrorMessage({ statusCode: e.response.status ?? 0, error: "", message: e.response.data.message });
                    return;
                }
            }
            setErrorMessage({ statusCode: 0, error: "", message: "Login failed" });
            return;
        }
    }

    const changeValue = (fieldName: string, e: React.ChangeEvent<HTMLInputElement>) => {
        let newValues = fieldValues;
        switch (fieldName) {
            case "email": 
                newValues.email = e.target.value;
                break;
            case "password": 
                newValues.password = e.target.value;
                break;
            case "remember": 
                newValues.remember =  e.target.checked;
                break;
        }
        setFieldValues(newValues);
    }
    
    return <Main>
        <CssBaseline />
        <Box sx={{ width: "100%", maxWidth: 520, display: "flex", flexDirection: "column", alignItems: "center", gap: 2 }}>
            {/* herp logo above the card, outside it, at half the card's width — matches the installer. */}
            <Box component="img" src={logo} alt="herp" sx={{ width: "50%", height: "auto" }} />
            <Paper sx={{ mt: 0, width: "100%" }}>
            <Typography component="h1" variant="h5">
                Login
            </Typography>


            <MessageBox message={errorMessage.message} variant="error" />

            <Form onSubmit={formSubmit}>
            <FormControl margin="normal" required fullWidth>
                <InputLabel htmlFor="email">Email Address</InputLabel>
                <Input id="email" name="email" autoComplete="email" autoFocus onChange={(e: React.ChangeEvent<HTMLInputElement>) => { changeValue("email", e); }} />
            </FormControl>
            <FormControl margin="normal" required fullWidth>
                <InputLabel htmlFor="password">Password</InputLabel>
                <Input name="password" type="password" id="password" autoComplete="current-password" onChange={(e: React.ChangeEvent<HTMLInputElement>) => { changeValue("password", e); }} />
            </FormControl>
            <FormControlLabel
                control={<Checkbox data-testid="rememberMe" value="remember" color="primary" onChange={(e: React.ChangeEvent<HTMLInputElement>) => { changeValue("remember", e); }} />}
                label="Remember me"
            />
            <Button
                type="submit"
                fullWidth
                variant="contained"
                color="primary"
                disabled={isLoading}
                data-testid="submit"
                sx={{
                    mt: 1
                }}
            >
                {isLoading && <CircularProgress size={24} sx={{
                    position: 'absolute',
                    top: '50%',
                    left: '50%',
                    marginTop: "-12px",
                    marginLeft: "-12px",
                }} />}
                Sign in
            </Button>
            </Form>
            </Paper>
        </Box>
    </Main>
    
}