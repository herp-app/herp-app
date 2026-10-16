import * as Https from 'node:https';
import * as Tls from 'node:tls';

/**
 * @file How Cloud Connect checks herp Cloud's certificates: against the public CA bundle Node ships
 * (`tls.rootCertificates`), and always. Given explicitly, so neither `NODE_TLS_REJECT_UNAUTHORIZED=0`
 * nor `NODE_EXTRA_CA_CERTS`, which an installation may set for its own reasons (a self-signed
 * Meilisearch, an internal registry), weakens the one connection that carries the instance's tokens
 * and its consumers' Bearer secrets.
 */

/** The TLS options of every connection to herp Cloud: cloud-api's requests and the relay's socket. */
export function cloudTlsOptions(): { ca: Array<string>; rejectUnauthorized: true } {
    return { ca: [...Tls.rootCertificates], rejectUnauthorized: true };
}

/** A dedicated agent for cloud-api over https, apart from the process-wide default agent. */
export function createCloudHttpsAgent(): Https.Agent {
    return new Https.Agent({ ...cloudTlsOptions(), keepAlive: false });
}
