import type { HerpId } from "./general.js";
import type { IAppInstallationData, IAppPublicApi } from "./IApp.js";
import type { IPermission } from "./IPermission.js";

/**
 * @file The shape of `manifest.yml`. It says what an app is (identity, version), what it asks for
 * (permissions, ingress ports, settings, volumes, sidecars, and whether it may act as the user it
 * works for) and where it keeps what it ships, its readme and its documentation included. Read by `parseManifest` in
 * `appFiles`, which both the SDK and the core use.
 */

/**
 * A permission an app requests, plus a `required` flag.
 *
 * `required: false` marks the permission as optional — the operator may revoke it at install
 * without disabling the app (graceful degradation). The flag is manifest-only metadata and
 * is stripped before the permission reaches the core install endpoint (which does not accept it).
 */
export type IAppManifestPermission = Omit<IPermission, "_hid"> & {
    required?: boolean;
};

/**
 * A port the app needs to be reachable on from outside the core's network.
 *
 * An app talks to the core over the internal network and needs nothing published for that. This is
 * for the other direction: something that is not herp — a backup client on another machine, a
 * WebDAV mount in a file manager — has to reach the app itself. The app states *that* it needs a
 * listener and what it is for; it never states a host port, because on which port (and on which
 * interface) it appears is the operator's to decide and the operator's alone to resolve when two
 * apps want the same number.
 *
 * Declaring is asking: nothing is published until an operator maps it, and a mapping can be taken
 * away again — the app then runs unreachable from outside, which is what `required` warns about.
 */
export interface IAppManifestIngress {
    /** The port inside the container the app listens on. */
    port: number;
    /** What this port is for, in the operator's words — shown at the review. */
    label: string;
    /** Longer explanation, if the label cannot carry it. */
    description?: string;
    /** `tcp` unless stated. */
    protocol?: 'tcp' | 'udp';
    /**
     * Whether the app is usable at all without this port being published. Default true.
     *
     * An optional port is a feature the operator can decline — the app keeps working, minus
     * whatever needed the listener.
     */
    required?: boolean;
}

/**
 * A named docker volume of the app. It keeps data that has to outlive the containers, and it is
 * the only kind of storage a sidecar may mount. A host folder is never possible.
 *
 * The core creates it as `herp-app-<alias>-<name>` on the docker host. An uninstall keeps it.
 */
export interface IAppManifestVolume {
    /** The name, like a sidecar name: `/^[a-z][a-z0-9_]{0,15}$/`. */
    name: string;
    /** Where the app container mounts it, an absolute path. Absent means only sidecars mount it. */
    path?: string;
}

/** A volume a sidecar mounts: one the manifest declares under `volumes`. */
export interface IAppManifestSidecarVolume {
    /** The name of a volume declared under `volumes`. */
    name: string;
    /** Where the sidecar mounts it, an absolute path. */
    path: string;
    /** Mount it read only. */
    readOnly?: boolean;
}

/**
 * A helper container the core runs next to the app, like Gotenberg for rendering or Samba for a
 * file share. It runs in the network of the app only, so only the app reaches it. The app finds
 * it in the env `HERP_SIDECAR_<NAME>_HOST` and `HERP_SIDECAR_<NAME>_PORT`.
 *
 * Asking, not taking: the operator sees the sidecars at the review, and the consent covers them.
 * A sidecar gets no privileges, no devices, no host network and no host folder. The manifest
 * parser refuses every key that is not listed here.
 */
export interface IAppManifestSidecar {
    /** The name, `/^[a-z][a-z0-9_]{0,15}$/`, so the env names above are valid. Not `next`. */
    name: string;
    /** What the sidecar is, in the operator's words. Shown at the review. */
    label: string;
    description?: string;
    /** The image with a pinned tag or a digest. `latest` or no tag is refused. */
    image: string;
    /** The port the sidecar serves on inside the app network. Given to the app as `_PORT`. */
    port?: number;
    /** Environment of the sidecar. Values are strings. */
    env?: Record<string, string>;
    /** Command override, as a list of arguments. */
    command?: Array<string>;
    /** The user the sidecar runs as, like `1000` or `1000:1000`. */
    user?: string;
    /** Volumes the sidecar mounts. */
    volumes?: Array<IAppManifestSidecarVolume>;
    /** Ports of the sidecar that must be reachable from outside, like the ingress of the app. */
    ingress?: Array<IAppManifestIngress>;
    /** Whether the app works at all without it. Default true. */
    required?: boolean;
    /** Only for an optional sidecar: whether it runs when nobody chose. Default false. */
    enabledByDefault?: boolean;
    /**
     * Start it only after the app registered. For a sidecar that reads what the app writes at its
     * boot, like a Samba config in a shared volume.
     */
    startAfterApp?: boolean;
}

/**
 * Where an app keeps the things it ships, relative to its working directory.
 *
 * Every entry is optional and every area has a default folder of the same name. Declaring one is
 * how an app says "look here instead"; leaving it out means "the default, if it exists". The
 * difference matters when the folder is not there: a declared path that does not exist is a
 * packaging mistake and stops the app, an absent default folder simply means this app
 * ships nothing of that kind.
 */
export interface IAppManifestPaths {
    /** Bundle configuration as plain config ymls. Default: `config`. */
    config?: string;
    /** Migration ymls, applied in filename order. Default: `migrations`. */
    migrations?: string;
    /** Release notes, one markdown file per version. Default: `releases`. */
    releases?: string;
    /**
     * Where the app keeps what it *writes*: its api credentials, and whatever else it persists
     * per installation. Default: `configuration`.
     *
     * The odd one out — the others are read at startup and this one is written to at runtime, which
     * is why it is also the folder the core bind-mounts from the host so it survives the container
     * being recreated. Declaring it here is what keeps the two sides in agreement: the app reads
     * from this path, and the core mounts to it. A path that does not exist yet is created rather
     * than being an error, because this folder is an output, not a delivery.
     */
    configuration?: string;
    /**
     * The documentation, markdown pages with `index.md` as the entry page. Default: `docs`.
     *
     * Not read at install like the folders above. The core reads it only when the page of the app
     * shows it. A folder without `index.md` is no documentation, and no error either.
     */
    docs?: string;
}

/**
 * One setting as a manifest declares it: the compact form of a herp field definition.
 *
 * Only what an author decides: the type, how it reads, whether it may stay empty, its default. The
 * core fills in the rest (hid, bundle, name) when it reads the package at install, update and
 * redeploy, and refuses a block it cannot use.
 */
export interface IAppSettingsFieldDefinition {
    /**
     * string, number, boolean, enumeration, date, document, block, multiple or secret. A secret is
     * only for an app the core runs, never inside a multiple, and has no default. Its value lives
     * in the core's secret store, and only the app itself reads it.
     */
    fieldType: string;
    /** What the admin form shows. Defaults to the key. */
    label?: string;
    description?: string;
    /** Settings are required unless they say otherwise, like every herp field. */
    optional?: boolean;
    defaultValue?: unknown;
    /** The field type's own options (`min`/`max`, `format`, …). */
    options?: Record<string, unknown>;
    /** An enumeration's choices (key → label), or the definition of one item of a multiple. */
    items?: Record<string, string> | IAppSettingsFieldDefinition;
    /** The sub-settings of a document or block. */
    fields?: Record<string, IAppSettingsFieldDefinition>;
    /** A field widget hid (`FieldWidget.<hex>`) the admin form renders the setting with. */
    defaultInputWidget?: string;
    defaultDisplayWidget?: string;
}

/** The settings an app needs an administrator to decide; the values are kept by the core, never in this file. */
export interface IAppManifestSettings {
    /** The settings, by key. Keys are identifiers: a letter, then letters, digits or `_`. */
    fields: Record<string, IAppSettingsFieldDefinition>;
}

/**
 * The single declarative description of an app: identity, version, the permissions it needs,
 * and where the configuration it delivers at install can be found.
 *
 * It lives as `manifest.yml` in the app's working directory and is read by the `HerpApp`
 * constructor, so an app states what it is in a file an operator can open — outside the bundle,
 * outside the build, editable without a compiler.
 */
export interface IAppManifest {
    /** Unique app name, e.g. "shipping.herp.app". */
    name: string;
    /** Human-readable label shown in the herp UI. */
    label: string;
    /** Optional longer description. */
    description?: string;
    /** The bundle this app owns and installs into. */
    bundle: string;
    /**
     * App identity. The app author writes it today. Later it may become optional, and the core
     * would then mint it at the first registration.
     */
    hid: HerpId;
    /**
     * The app version, and the only place it is stated.
     *
     * This is what the core compares against the installed version to decide whether an update is
     * pending and which migrations that update spans, so it is the version of the *app* — what
     * the package.json of the source happens to say is a build detail and no longer read.
     */
    version: string;
    /** Permissions the app needs, each flagged required (default) or optional. */
    permissions?: Array<IAppManifestPermission>;
    /**
     * What every user gets on the content this app brings: permissions the first install adds to
     * the default user role (DEFAULT_USER_ROLE_HID). Only `allow` entries on the app's own content
     * are taken, `Content__<own bundle>` or one of its entities. The operator sees them in the
     * install review and may switch the grant off there. An update grants nothing: what the role
     * holds after the install is the operator's.
     */
    userRolePermissions?: Array<Omit<IPermission, "_hid">>;
    /** Where the shipped configuration, migrations and release notes live. */
    paths?: IAppManifestPaths;
    /**
     * Path to the app's icon, relative to the working directory — svg or png, at most 256 KB.
     *
     * Usually left out: an `icon.svg` or `icon.png` next to the manifest is found by convention.
     * Declaring a path is an intent, and a declared icon that is missing fails the package —
     * exactly the rule the folders follow.
     */
    icon?: string;
    /**
     * Path to the app's readme, relative to the working directory.
     *
     * Usually left out: a `README.md`, `Readme.md` or `readme.md` next to the manifest is found by
     * convention. A declared readme that is missing fails like a declared icon.
     */
    readme?: string;
    /** Configurations delivered at install (unchanged wire shape). */
    configurations?: IAppInstallationData["configurations"];
    /**
     * Ensure migrations the app ships, written by hand. They are merged with the ones in the
     * migrations folder. Applied via MigrationService at install.
     */
    migrations?: IAppInstallationData["migrations"];
    /**
     * Release notes declared inline, merged with whatever the releases folder holds.
     *
     * The folder is the normal way — a version's notes belong in a file the author can edit like any
     * other document. This exists for the same reason the two fields above do: an app that
     * assembles its manifest programmatically should not have to write files to say something.
     */
    releases?: IAppInstallationData["releases"];
    /** Declared outbound destinations. Only declared for now, not enforced yet. */
    egress?: Array<string>;
    /**
     * Ports the app needs reachable from outside the core's network. Asking, not taking: the
     * operator sees them at the review and decides which are published, on which host port and
     * on which interface.
     */
    ingress?: Array<IAppManifestIngress>;
    /**
     * Asks to act as the user the app works for: requests through the core's proxy and node calls
     * carry a short-lived token with that user's data permissions — no administration, except
     * through workflows the app starts, which run as the user. Shown in the install and update
     * review; granted only by the operator.
     */
    actAsUser?: boolean;
    /**
     * Asks for a public api through herp Cloud: `<slug>.cloud.herp.app/<prefix>/…` reaches the app's
     * own api. Asking, not taking: shown in the install and update review, granted by the operator,
     * and only reachable while the instance's entitlement names the app.
     */
    publicApi?: IAppPublicApi;
    /**
     * The settings an administrator decides for this app. The schema travels with the package;
     * the values are kept by the core and edited by administrators only.
     */
    settings?: IAppManifestSettings;
    /** Named volumes of the app. The only storage a sidecar may mount. */
    volumes?: Array<IAppManifestVolume>;
    /** Helper containers the core runs next to the app, in the network of the app. */
    sidecars?: Array<IAppManifestSidecar>;
}
