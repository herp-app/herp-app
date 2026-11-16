import type { IAppManifestSidecar, IAppSidecarContainer } from "herp-types";
import { describe, expect, it } from "vitest";
import {
    failedSidecarLabels, optionalSidecars, runningSidecarLabels, sidecarChoiceFromForm, sidecarChoiceSchema, sidecarChoiceValues, sidecarChoicePending, sidecarRuns,
} from "./appSidecars";

/**
 * @file Spec of the pure helpers for the choice of optional sidecars. The install wizard and the
 * dialog on the app page use them. Only optional sidecars get a switch, the switch starts at the
 * stored choice or else at the default of the manifest, and the form answer becomes the
 * `{ <name>: true | false }` the api takes. The lifecycle card names the sidecar containers that
 * run, names an optional sidecar that did not start apart from them (by its status, with or without
 * a container), and sees when the stored choice waits for a redeploy.
 */

const GOTENBERG: IAppManifestSidecar = { name: "gotenberg", label: "Gotenberg", image: "gotenberg/gotenberg:8.5.0" };
const SAMBA: IAppManifestSidecar = { name: "samba", label: "Samba", description: "A file share", image: "dperson/samba:1.0", required: false };
const EXTRA: IAppManifestSidecar = { name: "extra", label: "Extra", image: "extra/extra:1.0", required: false, enabledByDefault: true };
const SIDECARS = [GOTENBERG, SAMBA, EXTRA];
const container = (name: string): IAppSidecarContainer => ({ name, containerId: `id-${name}`, containerStatus: "running" });

describe("appSidecars", () => {
    it("finds only the optional sidecars", () => {
        expect(optionalSidecars(SIDECARS).map((sidecar) => sidecar.name)).toEqual(["samba", "extra"]);
        expect(optionalSidecars(undefined)).toEqual([]);
    });

    it("runs a required sidecar always and an optional one by choice or else by its default", () => {
        expect(sidecarRuns(GOTENBERG, { gotenberg: false })).toBe(true);
        expect(sidecarRuns(SAMBA)).toBe(false);
        expect(sidecarRuns(SAMBA, { samba: true })).toBe(true);
        expect(sidecarRuns(EXTRA)).toBe(true);
        expect(sidecarRuns(EXTRA, { extra: false })).toBe(false);
    });

    it("builds one boolean field per optional sidecar with a stable hid", () => {
        const schema = sidecarChoiceSchema(SIDECARS);

        expect(Object.keys(schema)).toEqual(["samba", "extra"]);
        expect(schema.samba).toMatchObject({ fieldType: "boolean", name: "samba", label: "Samba", description: "A file share" });
        expect(sidecarChoiceSchema(SIDECARS).samba._hid).toBe(schema.samba._hid);
        expect(schema.samba._hid).not.toBe(schema.extra._hid);
    });

    it("starts each switch at the stored choice or else at the default", () => {
        expect(sidecarChoiceValues(SIDECARS)).toEqual({ _hid: "", samba: false, extra: true });
        expect(sidecarChoiceValues(SIDECARS, { samba: true })).toEqual({ _hid: "", samba: true, extra: true });
    });

    it("turns the form answer into the choice the api takes, only for optional sidecars", () => {
        expect(sidecarChoiceFromForm(SIDECARS, { _hid: "", samba: true, extra: undefined, gotenberg: false }))
            .toEqual({ samba: true, extra: false });
    });

    it("names the sidecar containers that run by their label, or by their name when the record has no label", () => {
        expect(runningSidecarLabels(SIDECARS, [container("gotenberg"), container("extra")])).toEqual(["Gotenberg", "Extra"]);
        expect(runningSidecarLabels(SIDECARS, [container("old")])).toEqual(["old"]);
        expect(runningSidecarLabels(SIDECARS, undefined)).toEqual([]);
    });

    // An optional sidecar that did not start is on the record without a container id.
    it("names a sidecar that did not start apart from the ones that run", () => {
        const failed: IAppSidecarContainer = { name: "samba", containerId: "", containerStatus: "failed" };

        expect(runningSidecarLabels(SIDECARS, [container("gotenberg"), failed])).toEqual(["Gotenberg"]);
        expect(failedSidecarLabels(SIDECARS, [container("gotenberg"), failed])).toEqual(["Samba"]);
        expect(failedSidecarLabels(SIDECARS, [container("gotenberg")])).toEqual([]);
        expect(failedSidecarLabels(SIDECARS, undefined)).toEqual([]);
        // It was tried, so the choice does not wait for a redeploy.
        expect(sidecarChoicePending(SIDECARS, { samba: true, extra: false }, [container("gotenberg"), failed])).toBe(false);
    });

    // A start or restart that failed for an optional sidecar keeps its container, so the next start
    // tries it again. The status says that it did not start.
    it("names a sidecar that did not start at a start apart from the ones that run, also with its container", () => {
        const failed: IAppSidecarContainer = { name: "samba", containerId: "id-samba", containerStatus: "failed" };

        expect(runningSidecarLabels(SIDECARS, [container("gotenberg"), failed])).toEqual(["Gotenberg"]);
        expect(failedSidecarLabels(SIDECARS, [container("gotenberg"), failed])).toEqual(["Samba"]);
        // A sidecar stopped with its app is no failure.
        expect(failedSidecarLabels(SIDECARS, [{ ...container("gotenberg"), containerStatus: "exited" }])).toEqual([]);
        expect(sidecarChoicePending(SIDECARS, { samba: true, extra: false }, [container("gotenberg"), failed])).toBe(false);
    });

    it("sees when the stored choice differs from the sidecar containers that run", () => {
        const running = [container("gotenberg"), container("extra")];
        expect(sidecarChoicePending(SIDECARS, undefined, running)).toBe(false);
        expect(sidecarChoicePending(SIDECARS, { samba: true }, running)).toBe(true);
        expect(sidecarChoicePending(SIDECARS, { extra: false }, running)).toBe(true);
        expect(sidecarChoicePending(SIDECARS, undefined, [container("extra"), container("gotenberg")])).toBe(false);
        expect(sidecarChoicePending(undefined, undefined, undefined)).toBe(false);
    });
});
