import type { FormActionRef } from "../components/forms/FormAction";
import type { ISchema, IValues } from "herp-types";
import { useEffect, useMemo, useRef, useState } from "react";
import Axios from "axios";
import { Alert, Box, Button, CircularProgress, Paper, Typography } from "@mui/material";
import Config from "../Config";
import Form from "../components/forms/Form";
import generateTemporaryHid from "../utils/generateTemporaryHid";
import { FormValidationModes } from "herp-types";
import { TranslationLoader, TranslationProvider, useT } from "../components/translation/Translation";
import { DataContextProvider } from "../app/dataContext/DataContext";

type InstallStatus = "checking" | "needs-install" | "installed-during-flow" | "already-installed";

type InstallValues = {
    realName: string;
    username: string;
    email: string;
    password: string;
    language: string;
};

const installFormHid = generateTemporaryHid("Form");

/** Fetch translations for the install flow from the public endpoint. */
async function loadInstallTranslations(countryCode: string): Promise<{[key: string]: string}> {
    const res = await Axios.get(`${Config.backend_uri}/install/translations/${countryCode}`);
    // Backend may respond with `{strings: {...}}` (TranslationResolver shape) or already-flat values.
    return res.data?.strings ?? res.data ?? {};
}

function buildInstallSchema(languages: string[]): ISchema {
    const langItems: {[key: string]: string} = {};
    for (const code of (languages.length > 0 ? languages : ["en"])) {
        langItems[code] = code.toUpperCase();
    }

    return {
        realName: {
            _hid: generateTemporaryHid("Field__string"),
            type: "field",
            fieldType: "string",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            name: "realName",
            label: "Real Name",
        },
        username: {
            _hid: generateTemporaryHid("Field__string"),
            type: "field",
            fieldType: "string",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            name: "username",
            label: "Username",
        },
        email: {
            _hid: generateTemporaryHid("Field__string"),
            type: "field",
            fieldType: "string",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            name: "email",
            label: "E-Mail",
        },
        password: {
            _hid: generateTemporaryHid("Field__password"),
            type: "field",
            fieldType: "password",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            name: "password",
            label: "Password",
        },
        language: {
            _hid: generateTemporaryHid("Field__enumeration"),
            type: "field",
            fieldType: "enumeration",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            name: "language",
            label: "Language",
            defaultValue: "en",
            items: langItems,
        } as any,
    };
}

function InstallForm({ onLanguageChange, countryCode }: { onLanguageChange: (code: string) => void; countryCode: string; }) {
    const t = useT();
    const actionRef = useRef<FormActionRef>(null);
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [success, setSuccess] = useState(false);
    const [languages, setLanguages] = useState<string[]>([]);

    useEffect(() => {
        Axios.get(`${Config.backend_uri}/install/languages`)
            .then(res => setLanguages(Array.isArray(res.data) ? res.data : []))
            .catch(() => setLanguages(["en"]));
    }, []);

    const schema = useMemo(() => buildInstallSchema(languages), [languages]);

    if (success) {
        return (
            <>
                <Alert severity="success" sx={{ mb: 2 }}>
                    {t("Installation completed. Please sign in to continue.")}
                </Alert>
                <Button variant="contained" href="/" fullWidth>
                    {t("Go to login")}
                </Button>
            </>
        );
    }

    return (
        <>
            <Typography variant="h5" sx={{ mb: 2 }}>{t("Install herp")}</Typography>
            <Typography variant="body2" sx={{ mb: 3, color: "text.secondary" }}>
                {t("Create the first administrator account to finish the installation.")}
            </Typography>

            {error && <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>}

            <Form
                hid={installFormHid}
                name="installForm"
                schema={schema}
                values={{ _hid: "", language: countryCode }}
                actionRef={actionRef}
                configuration={{ mode: FormValidationModes.create }}
                onChange={(values) => {
                    const lang = (values as unknown as InstallValues).language;
                    if (lang && lang !== countryCode) onLanguageChange(lang);
                }}
                onSubmit={async (values) => {
                    setError(null);
                    const v = values as unknown as InstallValues;
                    try {
                        await Axios.post(`${Config.backend_uri}/install`, {
                            realName: v.realName,
                            username: v.username,
                            email: v.email,
                            password: v.password,
                            language: v.language,
                        });
                        setSuccess(true);
                    } catch (e: any) {
                        const msg = e?.response?.data?.message ?? e?.message ?? "Installation failed";
                        setError(msg);
                        throw e;
                    }
                }}
            />

            <Button
                variant="contained"
                fullWidth
                sx={{ mt: 2 }}
                disabled={saving}
                onClick={() => {
                    if (!actionRef.current) return;
                    setSaving(true);
                    actionRef.current.saved(() => setSaving(false));
                }}
            >
                {saving ? <CircularProgress size={20} sx={{ color: "white" }} /> : t("Install")}
            </Button>
        </>
    );
}

export default function InstallSection() {
    const [status, setStatus] = useState<InstallStatus>("checking");
    const [countryCode, setCountryCode] = useState<string>("en");
    const [topError, setTopError] = useState<string | null>(null);

    // Initial check whether the system is already installed.
    useEffect(() => {
        Axios.get(`${Config.backend_uri}/install`)
            .then(res => {
                setStatus(res.data?.installed ? "already-installed" : "needs-install");
            })
            .catch((e) => {
                setTopError(e?.response?.data?.message ?? e?.message ?? "Could not reach the server");
                setStatus("needs-install");
            });
    }, []);

    if (status === "checking") {
        return (
            <Box sx={{ display: "flex", justifyContent: "center", alignItems: "center", minHeight: "100vh" }}>
                <CircularProgress size={48} />
            </Box>
        );
    }

    if (status === "already-installed") {
        return (
            <Box sx={{ display: "flex", justifyContent: "center", alignItems: "center", minHeight: "100vh" }}>
                <Paper sx={{ p: 4, maxWidth: 480, width: "100%" }}>
                    <Alert severity="info" sx={{ mb: 2 }}>The system is already installed.</Alert>
                    <Button variant="contained" href="/" fullWidth>Go to herp</Button>
                </Paper>
            </Box>
        );
    }

    return (
        <DataContextProvider contextName="install" initialData={{}}>
            {/* enabled=false suppresses the auth-protected POST /translations/<cc> log-request
                for missing strings — the install flow runs unauthenticated. */}
            <TranslationProvider enabled={false}>
                <TranslationLoader countryCode={countryCode} customLoader={loadInstallTranslations}>
                    <Box sx={{ display: "flex", justifyContent: "center", alignItems: "center", minHeight: "100vh", p: 2 }}>
                        <Paper sx={{ p: 4, maxWidth: 520, width: "100%" }}>
                            {topError && <Alert severity="warning" sx={{ mb: 2 }}>{topError}</Alert>}
                            <InstallForm onLanguageChange={setCountryCode} countryCode={countryCode} />
                        </Paper>
                    </Box>
                </TranslationLoader>
            </TranslationProvider>
        </DataContextProvider>
    );
}
