import type { FormActionRef } from "../components/forms/FormAction";
import { Alert, Button as HerpButton, CircularProgress, Text } from "herp-ui";
import type { ISchema } from "herp-types";
import { useEffect, useMemo, useRef, useState } from "react";
import Axios from "axios";
import { Box, Button, Paper, Step, StepLabel, Stepper } from "@mui/material";
import Config from "../Config";
import Form from "../components/forms/Form";
import generateTemporaryHid from "../utils/generateTemporaryHid";
import logo from "../assets/logo-wt.svg";
import { FormValidationModes } from "herp-types";
import { TranslationLoader, TranslationProvider, useT } from "../components/translation/Translation";
import { DataContextProvider } from "../app/dataContext/DataContext";
import outer from "../ui/spacing/outerSpacing.module.css";
import u from "../ui/layout/utils.module.css";

/**
 * @file The install wizard of a fresh herp: first a notice that has to be confirmed (early
 * development, updates can break, no right to free support, as is), then the first administrator,
 * then the organization, which becomes the first tenant.
 */

type InstallStatus = "checking" | "needs-install" | "installed-during-flow" | "already-installed";

type InstallValues = {
    realName: string;
    username: string;
    email: string;
    password: string;
    language: string;
};

type TenantValues = {
    tenantTitle: string;
    tenantTimezone: string;
    tenantBaseCurrency: string;
};

const noticeFormHid = generateTemporaryHid("Form");
const userFormHid = generateTemporaryHid("Form");

/** The one checkbox of the notice step: the install goes on only when it is checked. */
const NOTICE_SCHEMA: ISchema = {
    understood: {
        _hid: generateTemporaryHid("Field__boolean"),
        type: "field",
        fieldType: "boolean",
        bundle: "Bundle.60225c7f7b6d3248e45a5f00",
        name: "understood",
        label: "I understand this.",
    } as unknown as ISchema[string],
};
const tenantFormHid = generateTemporaryHid("Form");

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

function buildTenantSchema(): ISchema {
    return {
        tenantTitle: {
            _hid: generateTemporaryHid("Field__string"),
            type: "field",
            fieldType: "string",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            name: "tenantTitle",
            label: "Organization name",
        },
        tenantTimezone: {
            _hid: generateTemporaryHid("Field__string"),
            type: "field",
            fieldType: "string",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            name: "tenantTimezone",
            label: "Timezone",
            defaultValue: "Europe/Berlin",
        } as any,
        tenantBaseCurrency: {
            _hid: generateTemporaryHid("Field__string"),
            type: "field",
            fieldType: "string",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            name: "tenantBaseCurrency",
            label: "Base currency",
            defaultValue: "EUR",
        } as any,
    };
}

function InstallWizard({ onLanguageChange, countryCode }: { onLanguageChange: (code: string) => void; countryCode: string; }) {
    const t = useT();
    const actionRef = useRef<FormActionRef>(null);
    const [step, setStep] = useState<0 | 1 | 2>(0);
    const [understood, setUnderstood] = useState(false);
    const [userValues, setUserValues] = useState<InstallValues | null>(null);
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [success, setSuccess] = useState(false);
    const [languages, setLanguages] = useState<string[]>([]);

    useEffect(() => {
        Axios.get(`${Config.backend_uri}/install/languages`)
            .then(res => setLanguages(Array.isArray(res.data) ? res.data : []))
            .catch(() => setLanguages(["en"]));
    }, []);

    const userSchema = useMemo(() => buildInstallSchema(languages), [languages]);
    const tenantSchema = useMemo(() => buildTenantSchema(), []);

    if (success) {
        return (
            <>
                <Alert severity="success" className={outer.mb2}>
                    {t("Installation completed. Please sign in to continue.")}
                </Alert>
                <Button variant="contained" href="/" fullWidth>
                    {t("Go to login")}
                </Button>
            </>
        );
    }

    // Step 2 submit: combine the captured admin account with the tenant and install.
    async function finish(tenant: TenantValues) {
        if (!userValues) return;
        setError(null);
        try {
            await Axios.post(`${Config.backend_uri}/install`, {
                realName: userValues.realName,
                username: userValues.username,
                email: userValues.email,
                password: userValues.password,
                language: userValues.language,
                tenantTitle: tenant.tenantTitle,
                tenantTimezone: tenant.tenantTimezone,
                tenantBaseCurrency: tenant.tenantBaseCurrency,
            });
            setSuccess(true);
        } catch (e: any) {
            const msg = e?.response?.data?.message ?? e?.message ?? "Installation failed";
            setError(msg);
            throw e;
        }
    }

    return (
        <>
            <Text className={u.mb2} variant="h5">{t("Install hERP")}</Text>
            <Stepper activeStep={step} sx={{ mb: 3 }}>
                <Step><StepLabel>{t("Before you start")}</StepLabel></Step>
                <Step><StepLabel>{t("Administrator")}</StepLabel></Step>
                <Step><StepLabel>{t("Organization")}</StepLabel></Step>
            </Stepper>

            {error && <Alert severity="error" className={outer.mb2}>{error}</Alert>}

            {step === 0 ? (
                <>
                    <Alert severity="warning" className={outer.mb2}>
                        <Text variant="bodyStrong">{t("hERP is in early development.")}</Text>
                        <ul>
                            <li>{t("Updates can break things, also the update path between versions.")}</li>
                            <li>{t("There is no right to free support. Paid support can be booked on herp.app.")}</li>
                            <li>{t("hERP is provided as is, without any warranty. See the LICENSE file.")}</li>
                        </ul>
                    </Alert>
                    <Form
                        hid={noticeFormHid}
                        name="installNoticeForm"
                        showSaveButton={false}
                        schema={NOTICE_SCHEMA}
                        values={{ _hid: "", understood }}
                        configuration={{ mode: FormValidationModes.create }}
                        onChange={(values) => setUnderstood((values as { understood?: unknown }).understood === true)}
                    />
                    <HerpButton variant="contained" fullWidth className={outer.mt2} disabled={!understood} onClick={() => setStep(1)}>
                        {t("Next")}
                    </HerpButton>
                </>
            ) : step === 1 ? (
                <>
                    <Text className={u.mb3} variant="body2" color="muted">
                        {t("Create the first administrator account.")}
                    </Text>
                    <Form
                        hid={userFormHid}
                        name="installUserForm"
                        schema={userSchema}
                        values={{ _hid: "", language: countryCode, ...(userValues ?? {}) }}
                        actionRef={actionRef}
                        configuration={{ mode: FormValidationModes.create }}
                        onChange={(values) => {
                            const lang = (values as unknown as InstallValues).language;
                            if (lang && lang !== countryCode) onLanguageChange(lang);
                        }}
                        onSubmit={async (values) => {
                            setError(null);
                            setUserValues(values as unknown as InstallValues);
                            setStep(2);
                        }}
                    />
                    <Button
                        variant="contained"
                        fullWidth
                        sx={{ mt: 2 }}
                        onClick={() => actionRef.current?.saved(() => {})}
                    >
                        {t("Next")}
                    </Button>
                </>
            ) : (
                <>
                    <Text className={u.mb3} variant="body2" color="muted">
                        {t("Set up your organization — this creates the first tenant. You can change it later.")}
                    </Text>
                    <Form
                        hid={tenantFormHid}
                        name="installTenantForm"
                        schema={tenantSchema}
                        values={{ _hid: "" }}
                        actionRef={actionRef}
                        configuration={{ mode: FormValidationModes.create }}
                        onSubmit={async (values) => { await finish(values as unknown as TenantValues); }}
                    />
                    <Box sx={{ display: "flex", gap: 1, mt: 2 }}>
                        <Button variant="outlined" disabled={saving} onClick={() => { setError(null); setStep(1); }}>
                            {t("Back")}
                        </Button>
                        <Button
                            variant="contained"
                            fullWidth
                            disabled={saving}
                            onClick={() => { setSaving(true); actionRef.current?.saved(() => setSaving(false)); }}
                        >
                            {saving ? <CircularProgress size={20} color="inherit" /> : t("Install")}
                        </Button>
                    </Box>
                </>
            )}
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
                    <Alert severity="info" className={outer.mb2}>The system is already installed.</Alert>
                    <Button variant="contained" href="/" fullWidth>Go to hERP</Button>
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
                        <Box sx={{ width: "100%", maxWidth: 520, display: "flex", flexDirection: "column", alignItems: "center", gap: 2 }}>
                            {/* herp logo above the card, outside it, at half the card's width. */}
                            <Box component="img" src={logo} alt="hERP" sx={{ width: "50%", height: "auto" }} />
                            <Paper sx={{ p: 4, width: "100%" }}>
                                {topError && <Alert severity="warning" className={outer.mb2}>{topError}</Alert>}
                                <InstallWizard onLanguageChange={setCountryCode} countryCode={countryCode} />
                            </Paper>
                        </Box>
                    </Box>
                </TranslationLoader>
            </TranslationProvider>
        </DataContextProvider>
    );
}
