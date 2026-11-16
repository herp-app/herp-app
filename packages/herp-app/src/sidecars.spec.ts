import { afterEach, describe, expect, it } from "@jest/globals";
import * as Fs from "fs";
import * as Os from "os";
import * as Path from "path";
import HerpApp from "./HerpApp.js";
import { sidecarAddress } from "./sidecars.js";

/**
 * @file Specs of `app.sidecar(name)`: where a sidecar the core started for this app is reached.
 * The core tells the app with `HERP_SIDECAR_<NAME>_HOST` and `_PORT`. The address has the host,
 * the port and a ready url. There is no address when the core did not start the sidecar (switched
 * off, an app the core does not run, a local dev process), so the app can fall back to a setting.
 * A name the manifest does not declare is a mistake in the code and throws.
 */
describe("sidecarAddress", () => {

    it("reads host and port from the env and builds the url", () => {
        const env = { HERP_SIDECAR_GOTENBERG_HOST: "pdf-gotenberg", HERP_SIDECAR_GOTENBERG_PORT: "3000" };

        expect(sidecarAddress("gotenberg", env)).toEqual({ host: "pdf-gotenberg", port: 3000, url: "http://pdf-gotenberg:3000" });
    });

    it("has no port and no url for a sidecar without a port", () => {
        expect(sidecarAddress("smb", { HERP_SIDECAR_SMB_HOST: "manufacturing-smb" })).toEqual({ host: "manufacturing-smb" });
    });

    it("ignores a port that is not a port number", () => {
        expect(sidecarAddress("smb", { HERP_SIDECAR_SMB_HOST: "manufacturing-smb", HERP_SIDECAR_SMB_PORT: "abc" }))
            .toEqual({ host: "manufacturing-smb" });
    });

    it("has no address when the core did not start the sidecar", () => {
        expect(sidecarAddress("gotenberg", {})).toBeUndefined();
        expect(sidecarAddress("gotenberg", { HERP_SIDECAR_GOTENBERG_HOST: "  " })).toBeUndefined();
    });
});

describe("app.sidecar", () => {

    const directories: Array<string> = [];

    afterEach(() => {
        for (const directory of directories.splice(0)) {
            Fs.rmSync(directory, { recursive: true, force: true });
        }
    });

    function appFolder(): string {
        const workdir = Fs.mkdtempSync(Path.join(Os.tmpdir(), "herp-app-sidecars-"));
        directories.push(workdir);
        Fs.writeFileSync(Path.join(workdir, "manifest.yml"), [
            "name: pdf",
            "label: PDF",
            "hid: App.6af9ae522142ce7a21c34433",
            "bundle: Bundle.6af9ae522142ce7a21c34434",
            "version: 1.0.0",
            "sidecars:",
            "  - name: gotenberg",
            "    label: Gotenberg",
            "    image: gotenberg/gotenberg:8.37.0",
            "    port: 3000",
            "    required: false",
        ].join("\n"));
        return workdir;
    }

    it("gives the address of a declared sidecar the core started", () => {
        const app = new HerpApp({ workdir: appFolder(), cache: { enabled: false } });
        const env = { HERP_SIDECAR_GOTENBERG_HOST: "pdf-gotenberg", HERP_SIDECAR_GOTENBERG_PORT: "3000" };

        expect(app.sidecar("gotenberg", env)?.url).toBe("http://pdf-gotenberg:3000");
        expect(app.sidecar("gotenberg", {})).toBeUndefined();
    });

    it("throws for a sidecar the manifest does not declare", () => {
        const app = new HerpApp({ workdir: appFolder(), cache: { enabled: false } });

        expect(() => app.sidecar("gotenburg", {})).toThrow(/declares no sidecar "gotenburg"/);
    });
});
