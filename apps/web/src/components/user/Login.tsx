import React, { useCallback, useEffect } from "react";
import axios from "axios";
import AvatarMui from '@mui/material/Avatar';
import Button from '@mui/material/Button';
import CssBaseline from '@mui/material/CssBaseline';
import FormControl from '@mui/material/FormControl';
import FormControlLabel from '@mui/material/FormControlLabel';
import Checkbox from '@mui/material/Checkbox';
import Input from '@mui/material/Input';
import InputLabel from '@mui/material/InputLabel';
import PaperMui from '@mui/material/Paper';
import Typography from '@mui/material/Typography';
import { CircularProgress} from "@mui/material";
import logo from '../../assets/logo.svg';
import Config from "../../Config";
import MessageBox from "../../ui/MessageBox";
import { useUserDispatch, useUserState } from "./UserContext";
import {styled} from "@mui/material/styles"
import Bowser from "bowser"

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

const Avatar = styled(AvatarMui)(({theme}) => ({
    width: 150,
    height: 150,
    margin: theme.spacing(1),
    backgroundColor: "#fff",
}));

const Form = styled("form")(({theme}) => ({
    marginTop: theme.spacing(1),
}));

const Authenticate = () => {
    const {authenticated} = useUserState();
    const refresh = useRefreshToken();

    React.useEffect(() => {
        if (authenticated === undefined) {
            refresh();
        }
    }, [refresh, authenticated]);

    return <CircularProgress size={48} sx={{
        position: 'absolute',
        top: '50%',
        left: '50%',
        marginTop: "-12px",
        marginLeft: "-12px",
    }} />
}

let refreshRequest: Promise<string | undefined> | undefined;
const useRefreshToken = () => {
    const dispatch = useUserDispatch();
    return useCallback(async () => {
        if (!refreshRequest) {
            refreshRequest = new Promise<string | undefined>((resolve, reject) => {
                axios.post(`${Config.backend_uri}/users/refresh`, {}).then(authToken => {
                    if (authToken?.data?.token) {
                        dispatch({type: "USER_LOGIN", authToken: "Bearer " + authToken.data.token });
                        resolve(authToken.data.token);
                        return;
                    }
                    
                    dispatch({type: "USER_LOGOUT"});
                    resolve(undefined);
                }).catch(error => {
                    dispatch({type: "USER_LOGOUT"});
                    resolve(undefined);
                });
            });
        }

        // reset itself after resolving
        refreshRequest.then(() => {
            refreshRequest = undefined;
        });

        return refreshRequest;
    }, [dispatch]);
};

const Login = (props: any) => {
    const {user, authToken, authenticated} = useUserState();
    const dispatch = useUserDispatch();
    const refreshToken = useRefreshToken();
    
    // Get User Info after token is created
    useEffect(() => {
        const loadUserData = async () => {
            if (authToken && !user._hid) {
                // Fetch User Info
                try {
                    const userInfo: any = await axios.get(Config.backend_uri + '/users/info', {
                        headers: {
                            'Authorization': authToken,
                        }
                    });
                    
                    if (userInfo.status === 200) {
                        dispatch({type: "USER_INFO", user: userInfo.data.user, adminMode: userInfo.data.adminMode});
                    }

                } catch (e: any) {
                    dispatch({type: "USER_LOGOUT"});
                }  

            }
        }

        loadUserData();
        return;
    }, [authToken, user, dispatch]);

    useEffect(() => {
        axios.interceptors.response.use((response) => {
            return response;
        }, async (error) => {
            if (error?.response?.status) {
                switch (error.response.status) {
                      case 401:
                        // refresh token
                        if (String(error.request.responseURL).endsWith("/users/refresh")) {
                            dispatch({type: "USER_LOGOUT"});
                            return;
                        }
                        try {
                            const token = await refreshToken();
                            if (token) {
                                // Retry the original request
                                error.config.headers['Authorization'] = `Bearer ${token}`;
                                return axios(error.config);
                            }
                        } catch (e) {
                            // otherwise logout
                            dispatch({type: "USER_LOGOUT"});
                        }
                        break;
                }
            }
            
            return Promise.reject(error);
        });
        
    }, [dispatch, refreshToken]);


    if (authToken && user._hid) {
        return props.children;
    }

    // First authenticate when remembered login
    console.log("authenticated", authenticated);
    if (authenticated === undefined) {
        return <Authenticate />
    }

    // Custom Screen for user loading
    if (authenticated !== undefined && !authenticated) {
        return <LoginForm />
    }
    
    
    return (
        <CircularProgress size={48} sx={{
            position: 'absolute',
            top: '50%',
            left: '50%',
            marginTop: "-12px",
            marginLeft: "-12px",
        }} />
    )
};

export default Login;
export { useRefreshToken };

function LoginForm() {
    const dispatch = useUserDispatch();
    const [fieldValues, setFieldValues] = React.useState({email: "", password: "", remember: false});
    const [isLoading, setIsLoading] = React.useState(false);
    const initialErrorMessage: IApiError = {statusCode: 0, error: "", message: ""}
    const [errorMessage, setErrorMessage] = React.useState(initialErrorMessage);

    const formSubmit = async (e: React.ChangeEvent<HTMLFormElement>) => {
        e.preventDefault();
        setIsLoading(true);
        const browser = Bowser.parse(window.navigator.userAgent);
        
        try {
            const authToken = await axios.post<{token: string}>(Config.backend_uri + '/users/login',
                { 
                    email: fieldValues.email, 
                    password: fieldValues.password,
                    remember: fieldValues.remember,
                    deviceName: `${browser.platform.vendor} ${browser.platform.type} - ${browser.os.name} ${browser.os.version} - ${browser.browser.name} ${browser.browser.version}`,
                },
                {
                    headers: {
                        "Content-Type": "application/json; charset=utf-8",
                    },
                }
            );

            dispatch({type: "USER_LOGIN", authToken: "Bearer " + authToken.data.token });

            setErrorMessage({statusCode: 0, error: "", message: ""});
            setIsLoading(false);
        } catch (e: unknown) {
            setIsLoading(false);
            if (axios.isAxiosError(e))  {
                if (e.response?.status === 401) {
                    setErrorMessage({statusCode: 401, error: "", message: "Failed to authenticate"});
                    return;
                }

                if (e.response?.data) {
                    setErrorMessage(e.response.data as IApiError);
                }
            }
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
        <Paper>
            <Avatar>
                <img src={logo} style={{margin: 15}} alt="herp logo" />
            </Avatar>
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
    </Main>
    
}