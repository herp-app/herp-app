import type { IAppIngressPort, IAppPublishedPort } from "herp-types";
import { describe, expect, it } from "vitest";
import { portFormKey, portsFromForm, publishedFor } from "./appPorts";

/**
 * @file Spec of the pure helpers of the ports dialog. A port of a sidecar is its own entry: it has
 * its own form key, it finds only its own mapping, and a saved mapping names its sidecar again. So
 * an app port 445 and a sidecar port 445 never take each other's place.
 */

const APP_445: IAppIngressPort = { port: 445, label: "App SMB" };
const SAMBA_445: IAppIngressPort = { port: 445, label: "SMB", sidecar: "samba" };
const APP_UDP: IAppIngressPort = { port: 53, label: "DNS", protocol: "udp" };

describe("portFormKey", () => {
    it("tells the port of a sidecar from the same port of the app", () => {
        expect(portFormKey(APP_445)).not.toBe(portFormKey(SAMBA_445));
        expect(portFormKey(APP_445)).toBe("p445_tcp");
        expect(portFormKey(APP_UDP)).toBe("p53_udp");
    });
});

describe("publishedFor", () => {
    const published: Array<IAppPublishedPort> = [
        { container: 445, host: 1445 },
        { container: 445, host: 445, bindAddress: "10.0.0.5", sidecar: "samba" },
    ];

    it("finds only the mapping of the same container", () => {
        expect(publishedFor(APP_445, published)?.host).toBe(1445);
        expect(publishedFor(SAMBA_445, published)?.host).toBe(445);
        expect(publishedFor(APP_UDP, published)).toBeUndefined();
    });
});

describe("portsFromForm", () => {
    it("names the sidecar of a mapping and leaves out the ports without a host port", () => {
        const submitted = {
            [portFormKey(APP_445)]: { host: "", bindAddress: "" },
            [portFormKey(SAMBA_445)]: { host: 445, bindAddress: " 10.0.0.5 " },
            [portFormKey(APP_UDP)]: { host: 5353 },
        };

        expect(portsFromForm([APP_445, SAMBA_445, APP_UDP], submitted)).toEqual([
            { container: 445, host: 445, protocol: "tcp", bindAddress: "10.0.0.5", sidecar: "samba" },
            { container: 53, host: 5353, protocol: "udp" },
        ]);
    });
});
