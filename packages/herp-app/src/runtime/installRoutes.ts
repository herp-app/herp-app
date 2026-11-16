import type { IApp, IAppDocsDelivery, IAppInstallationData, IAppInstallationResponse, IAppSettingsChanged } from "herp-types";
import { APP_SETTINGS_CHANGED_PATH } from "herp-types";
import type HerpConnect from "herp-connect";
import type { FastifyInstance } from "fastify";
import { isSignedByCore } from "../core/verifyCoreSignature.js";

/**
 * @file The routes the core uses to install an app and to tell it about saved settings.
 * `GET /install` and `GET /install/docs` hand out what the app delivers.
 * `POST /install` takes the credentials. The settings-changed call must be signed by the core.
 * HerpAppInstance registers them on the core-facing server and passes in what happens next.
 */

/** What the install routes need from the running app. */
export interface IInstallRoutesContext {
    /** The connector whose credentials `POST /install` sets and the signature check reads. */
    connector: HerpConnect;
    /** The app as registered. Its hid is used when the settings-changed call names none. */
    config: IApp;
    installationData: IAppInstallationData;
    docs: IAppDocsDelivery;
    /** Called after the credentials of an install were taken. */
    onInstalled: (data: IAppInstallationResponse) => void;
    /** Called after a signed settings-changed call was answered. */
    onSettingsChanged: (event: IAppSettingsChanged) => void;
}

/** Register the install routes and the settings-changed route on the core-facing server. */
export function registerInstallRoutes(fastify: FastifyInstance, context: IInstallRoutesContext): void {
    const { connector } = context;

    fastify.get('/install', (req, res) => {
        res.send(context.installationData);
    });

    // The readme and the documentation, for the page of the app in herp. Under /install and
    // not /docs, so an app can still serve its own /docs (the gateway app does).
    fastify.get('/install/docs', (req, res) => {
        res.send(context.docs);
    });

    fastify.post<{Body: IAppInstallationResponse}>('/install', (req, res) => {
        const data = req.body;

        connector.config.apiKey = data.apiKey;
        connector.config.apiSecret = data.apiSecret;

        context.onInstalled(data);
        res.send({});
    });

    // The core says an admin saved the settings. The call is signed with the api key the app
    // holds now. So the signature proves the caller knows that key, and a call signed with any
    // other key is refused. It is not more than that. POST /install above takes new credentials
    // without a check, so whoever can reach this port can hand over a key first and then sign
    // with it. The answer goes out before the handlers run. The core does not wait for the
    // app's work. A failing handler is the app's own business.
    fastify.post<{Body: IAppSettingsChanged}>(APP_SETTINGS_CHANGED_PATH, (req, res) => {
        if (!isSignedByCore({ method: req.method, url: req.url, headers: req.headers }, connector.config)) {
            res.code(401).send({ reason: "unsigned" });
            return;
        }
        const event: IAppSettingsChanged = { app: String(req.body?.app ?? context.config._hid), changedAt: String(req.body?.changedAt ?? new Date().toISOString()) };
        res.code(204).send();
        context.onSettingsChanged(event);
    });
}
