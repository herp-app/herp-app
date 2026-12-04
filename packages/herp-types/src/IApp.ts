import type { IAppBlocks } from "herp-blocks";
import type { HerpId, IPermission, ISchema, IValues } from "./types.js";
import type { IAppMigration } from "./IMigration.js";
import type { IParsedAppRelease, IAppRelease } from "./IAppRelease.js";
import type { IAppManifest, IAppManifestIngress, IAppManifestSidecar, IAppManifestVolume } from "./IAppManifest.js";
import type { IAppSettingsSchema } from "./IAppSettings.js";
import type { IConfigChange } from "./IConfigChange.js";
import type { IRequirement } from "./IFeature.js";

/**
 * @file The app contracts shared by the core and the app SDK. It holds the app record and what
 * travels with an app: its registration, endpoints (tasks and workflow nodes with their
 * request/response wire shape, and entries of the search palette with the shape the web gets them
 * in), published ports, icon, installation data, the review the core
 * answers with, health, what the viewer may do with one app (`_can`), and one line of the
 * container log of an app (`IAppLogLine`). It also holds the sidecars: the consented spec on the
 * record, and the containers and choices of this installation. The block registration of an app
 * (`blocks`) is typed by herp-blocks, which owns that vocabulary. The record says whether the
 * consented package ships features (`hasFeatures`). The features of a package appear in the review
 * with their state (`IAppReviewFeature`), and the operator's choice travels in the install and
 * update options. Every `requires` entry of a feature or a core appears in the review with how this
 * instance meets it (`IAppReviewRequirement`), and a run that also switches on a feature of another
 * installed app names it (`IAppCoActivation`, `alsoActivated`).
 */

/** The `node` declaration of an app endpoint (AppSchema):
 *  the contract an app ships at registration time for the workflow node
 *  it provides. `configuration`/`inputs`/`outputs` are field-definition maps
 *  and feed the node type schemas directly. */
export interface IAppNodeEndpoint {
    _hid?: HerpId;
    path: string;
    /** Palette label of the node; falls back to "<app>: <path>". */
    label?: string;
    description?: string;
    /** Material icon name; falls back to "cloud". */
    icon?: string;
    /** Request timeout in ms; non-positive values fall back to the engine's
     *  default (30000 ms). */
    timeout?: number;
    configuration?: ISchema;
    inputs?: ISchema;
    outputs?: ISchema;
    /** Outputs whose fields a `schema` setting defines: output key → key of
     *  that `schema` field in `configuration`. The designer then offers the
     *  configured fields as pills under the output. */
    outputSchemaFrom?: Record<string, string>;
}

/**
 * Authoring shape of `app.node(...)` (herp-app SDK) — the ergonomic
 * twin of {@link IAppTask}: the SDK derives the route (`/nodes/<name>`
 * unless `path` overrides it), registers the fastify handler, answers the
 * engine protocol and collects the endpoint into the registration payload.
 */
export interface IAppNodeConfiguration extends Omit<IAppNodeEndpoint, '_hid' | 'path'> {
    /** Node name — route defaults to `/nodes/<name>`, so the node type id
     *  reads `workflow/app/<appName>/nodes/<name>`. */
    name: string;
    /** Explicit route path override (must start with "/"). */
    path?: string;
}

/**
 * The `paletteEntry` declaration of an app endpoint: an entry the app adds to the search palette
 * (Cmd+K). Choosing it opens a panel of the app inside the palette. The panel is a widget bundle the
 * app serves under its UI root, loaded like the bundle of an app field widget. The SDK collects it
 * from `app.paletteEntry(...)` into the registration payload.
 */
export interface IAppPaletteEntryEndpoint {
    /** Unique among the palette entries of the app. */
    name: string;
    /** What the palette lists before the typed text, e.g. "Write a note". In English, the web translates it. */
    label: string;
    description?: string;
    /** Material icon name; the palette falls back to "apps". */
    icon?: string;
    /** Bundle path relative to the app's UI root, e.g. `widgets/palette.js`: no leading slash, no `..` segment. */
    entry: string;
    /** The module export that holds the panel component; `default` when empty. */
    export?: string;
    /**
     * A short word the palette lists after a `/`, e.g. `note` for `/note`: a letter, then letters,
     * digits and dashes, at most 24 (`isValidPaletteCommand` in `herp-types/utils`). Unique among the
     * entries of the app; two apps may share one, and the palette then lists both.
     */
    command?: string;
    /**
     * Where the palette lists the entry, higher lists higher: a whole number from 0 to 800
     * (`isValidPaletteWeight` in `herp-types/utils`). Without one it is 500, above navigation (400)
     * and records (300); the calculator (900) stays above every entry.
     */
    weight?: number;
}

/** Authoring shape of `app.paletteEntry(...)` (herp-app SDK): the same fields as the endpoint. */
export type IAppPaletteEntryConfiguration = IAppPaletteEntryEndpoint;

/**
 * One palette entry as `GET /api/apps/palette-entries` serves it to the web: only entries of
 * installed apps the user may read (the right List apps), with the url of the panel bundle.
 */
export interface IAppPaletteEntry {
    /** `<app hid>/<name>`, unique across all apps. */
    id: string;
    /** The hid of the app. */
    app: string;
    /** The name of the app, which `appFetch` takes. */
    appName: string;
    name: string;
    label: string;
    description?: string;
    icon?: string;
    /** Where the web loads the panel bundle from: `/apps/<safeName>/ui/<entry>?v=<installed version>`. */
    url: string;
    /** The module export that holds the panel component; `default` when empty. */
    export?: string;
    /** The word the palette lists after a `/`, when the entry has one. */
    command?: string;
    /** Where the palette lists the entry, when the app set it; the web uses 500 otherwise. */
    weight?: number;
}

/** The request body an app node endpoint receives from the workflow
 *  engine when its node executes. */
export interface IAppNodeRequest {
    jobId: string;
    nodeId: string;
    /** Stable across re-runs of the same node in the same job (reclaim after
     *  a runner crash) and distinct per pass of a loop container — apps
     *  deduplicate side effects with it. It names the node run and the pass,
     *  not the work item: after a reclaim a loop runs again from its first
     *  pass, and a While loop whose passes pick their item from state earlier
     *  passes changed can bring a different item under a key already used.
     *  Opaque to apps: `<jobId>:<nodeId>` at top level, plus one
     *  `:<containerId>[<pass>]` segment per enclosing loop, outermost first.
     *  The job's user and tenant travel as the `x-herp-caller` and `x-tenant`
     *  headers (no tenant for a job without one, e.g. a plain cron trigger:
     *  it runs in the installation's default tenant) and, for an app granted
     *  actAsUser, a user token as `x-herp-user-token`. */
    idempotencyKey: string;
    config: Record<string, unknown>;
    inputs: Record<string, unknown>;
    /** Where the app completes an async execution:
     *  POST /api/workflows/jobs/:jobId/resume { token, payload: outputs }.
     *  The token is stable across re-runs of the same node in the same job,
     *  and a callback that arrives before the job is parked is buffered
     *  server-side — apps never need to retry a resume call. */
    callback: { jobId: string; token: string };
}

/** What an app node endpoint answers. `{ async: true }` (or HTTP 202)
 *  parks the job; the app later completes it through the resume
 *  callback. Otherwise `outputs` are published to the job context. */
export interface IAppNodeResponse {
    async?: boolean;
    outputs?: Record<string, unknown>;
}

/**
 * One published port of a managed app: what the operator decided, not what the app asked for.
 *
 * `container` names the listener inside the container — it has to be one the app's manifest
 * declares under `ingress`. `host` and `bindAddress` are the operator's: which port on the docker
 * host it appears as, and on which interface. Binding to a single address is what keeps one app
 * on the internal network and another on the outward-facing one, without either app knowing.
 */
export interface IAppPublishedPort {
    /** The port inside the container — one the manifest declares as ingress. */
    container: number;
    /** The port on the docker host it is published as. */
    host: number;
    /** Host interface to bind to. Absent means all of them (`0.0.0.0`). */
    bindAddress?: string;
    /** `tcp` unless stated — follows the ingress declaration. */
    protocol?: 'tcp' | 'udp';
    /** The sidecar this port belongs to. Absent means the app container itself. */
    sidecar?: string;
}

/**
 * One port that must be reachable from outside, as the ports of an app list it: the ingress of the
 * app, and the ingress of its sidecars with the name of the sidecar.
 */
export interface IAppIngressPort extends IAppManifestIngress {
    /** The sidecar that asks for it. Absent means the app container itself. */
    sidecar?: string;
}

/** One sidecar container this installation runs for an app. */
export interface IAppSidecarContainer {
    /** The name of the sidecar in the manifest. */
    name: string;
    /** The id docker gave the container. */
    containerId: string;
    /** The last state seen. */
    containerStatus: string;
}

/**
 * What the viewer may do with one app, as the single read of an app reports it (`_can`). Each
 * flag is a registered App right: `settings` opens the app settings, `logs` reads the container
 * log. An administrator holds both. A page uses it to show only the tabs the viewer can use.
 */
export interface IAppCapabilities {
    settings: boolean;
    logs: boolean;
}

/**
 * One line of the container log of an app, as `GET /api/apps/:id/logs` answers it inside an
 * `IListResponse`. `time` is the time docker wrote the line, in UTC with nine digits after the
 * second (`2026-11-15T10:00:00.123456789Z`), so two times compare as strings. It is empty when
 * docker gave no time. `line` is the text without the time and without the line break.
 */
export interface IAppLogLine {
    stream: 'stdout' | 'stderr';
    time: string;
    line: string;
}

export interface IApp extends IValues {
    type: "app";
    bundle: string;
    name: string;
    label: string;
    description?: string;
    host: string;
    port: number;
    frontendURI?: string;
    /** The manifest the operator approved at installation. */
    installationChecksum?: string;
    /** The operator granted the manifest's actAsUser at the last install or update; written only by the core. */
    actAsUser?: boolean;
    /**
     * The operator granted the manifest's public api at the last install or update: the prefix it is
     * reachable under (`<slug>.cloud.herp.app/<prefix>/…`); written only by the core.
     */
    publicApiPrefix?: string;
    /**
     * The manifest of a pending update, armed when the operator asked to see it.
     *
     * Kept apart from `installationChecksum` on purpose: that one records consent already given,
     * and an update that is looked at and abandoned must not overwrite it. On a successful update
     * this becomes the new installationChecksum.
     */
    updateChecksum?: string;
    installed?: boolean;
    /** The version the running container reports — refreshed on every registration. */
    version: string;
    /**
     * The version the *configuration* is at, written only by a successful install or update.
     *
     * Separate from `version` because the two drift apart on purpose: swap the image and the
     * container registers its new version long before anything has been migrated. That difference
     * is what makes an update visible, and it also keeps the migration range honest — reading the
     * lower bound from `version` would make it equal to the upper one, and every migration of the
     * new version would be skipped without a trace. Undefined until the first installation.
     */
    installedVersion?: string;
    /** True when the core runs this app's container itself (Docker-managed),
     *  as opposed to a self-registered external/dev app. Undefined/false ⇒
     *  external: no container lifecycle, works purely via self-registration. */
    managed?: boolean;
    /**
     * The one name a managed app's container lives under (managed only).
     *
     * Assigned by the core at add time — operator-chosen or derived from the image — and used for
     * everything that has to agree: the container name, its network alias, the recorded host and
     * the config folder on the core's host. Undefined for records from before the field existed;
     * their containers ran under `name`.
     */
    alias?: string;
    /** Image reference incl. tag/digest the managed container runs (managed only). */
    image?: string;
    /** Optional registry / pull server the image is fetched from (managed only). */
    pullSource?: string;
    /**
     * Path inside the container the app keeps its own configuration in (managed only).
     *
     * Read out of the image's manifest at install and remembered, so starting a container does not
     * have to look into the image again — and so the core mounts exactly where the app reads.
     * An update refreshes it: an app is allowed to move the folder between versions.
     */
    configurationPath?: string;
    /**
     * The app's icon as an Asset reference (`Content__system__assets.<id>`), written by the
     * core at install, refreshed by updates and cleared when a version ships none. The same asset
     * serves as the app user's avatar, so the app is recognisable wherever users appear.
     */
    icon?: string;
    /**
     * The ports of this app the operator decided to publish on the docker host (managed only).
     *
     * The operator's answer to what the manifest's `ingress` asks for, and the only place a host
     * port is ever decided. Empty or absent means nothing is published — the safe default an app
     * cannot talk its way out of. Applied when the container is created, so a change takes effect
     * on the next redeploy.
     */
    publishedPorts?: Array<IAppPublishedPort>;
    /**
     * The sidecars the operator agreed to, from the consented package. Written only by install and
     * update, never by a registration. Redeploy, reconcile and the swap of an update start the
     * sidecars from here, never from the image.
     */
    sidecars?: Array<IAppManifestSidecar>;
    /** The volumes the operator agreed to, from the consented package, like `sidecars`. */
    volumes?: Array<IAppManifestVolume>;
    /**
     * Whether the consented package ships at least one feature. Written only by the core, from the
     * consented package at install and update, like `sidecars`. Absent counts as false.
     */
    hasFeatures?: boolean;
    /**
     * Which optional sidecars this installation runs, by name. A sidecar without an entry follows
     * its `enabledByDefault`. A required sidecar always runs. Installation-local.
     */
    sidecarsEnabled?: Record<string, boolean>;
    /** The sidecar containers this installation runs (managed only). Installation-local. */
    sidecarContainers?: Array<IAppSidecarContainer>;
    /** Runtime-assigned container id the core steers for start/stop/restart (managed only). */
    containerId?: string;
    /** Last observed container lifecycle state (managed only). */
    containerStatus?: string;
    /**
     * The settings this app declares: the schema only, the values are kept in the app's settings
     * document. Written by the core from the package's manifest at install, update and redeploy,
     * and replaced as a whole.
     */
    settingsSchema?: IAppSettingsSchema;
    endpoints?: {
        task?: IAppTask;
        node?: IAppNodeEndpoint;
        paletteEntry?: IAppPaletteEntryEndpoint;
    }[];
    /**
     * The document types the app renders and the block types they are made of (herp-blocks). Like
     * the endpoints it comes with the registration of the running process and is replaced as a
     * whole. The core offers the document types of installed apps under /api/blocks/documentTypes.
     */
    blocks?: IAppBlocks;
}

/**
 * An app's icon as delivered: the file, its type, and the bytes as base64 — the one encoding
 * that carries svg and png alike, over every transport an installation read takes.
 *
 * Travels OUTSIDE the consented installation payload, like the manifest: the icon is cosmetic
 * identity, and changing it must not invalidate a recorded consent.
 */
export interface IAppIcon {
    filename: string;
    mimeType: string;
    /** The file's bytes, base64-encoded. */
    content: string;
}

/**
 * One image a release note references, as delivered with the package.
 *
 * A note may only show what its package ships: an external URL is never fetched (a changelog must
 * not learn when an operator reads it), so images travel as bytes alongside the notes. Like the
 * icon they ride OUTSIDE the consented payload — illustration, not behaviour.
 */
export interface IAppReleaseImage {
    /** The path the note references, relative to the releases folder, posix separators. */
    path: string;
    mimeType: string;
    /** The file's bytes, base64-encoded. */
    content: string;
}

export interface IAppInstallationData {
    /**
     * Raw bundle configuration the app ships — one entry per config object, the same shape the
     * yml files in the configurations tree have. The core turns these into ensure operations at
     * install; the app does not pre-compute them.
     *
     * `name` is optional because not every config type has one (a translation is identified by
     * bundle + language).
     */
    configurations?: Array<
        {
            [key: string]: any;
            type: string;
            name?: string;
        }
    >,
    permissions?: Array<Omit<IPermission, "_hid">>;
    /**
     * The manifest's userRolePermissions, inside the consented payload; present only when it has
     * some. The first install adds them to the default user role.
     */
    userRolePermissions?: Array<Omit<IPermission, "_hid">>;
    /** Ensure migrations the app ships; the core applies them via MigrationService at install. */
    migrations?: Array<IAppMigration>;
    /**
     * Release notes, one per version the app knows about — raw, in no particular order.
     *
     * An app ships all of them because it has no idea which version an installation is on; the
     * core picks the range it needs, exactly as it does with the migrations.
     */
    releases?: Array<IAppRelease>;
    /** The manifest's actAsUser, inside the consented payload; present only when true. */
    actAsUser?: boolean;
    /** The manifest's public api request, inside the consented payload; present only when asked for. */
    publicApi?: IAppPublicApi;
    /** The manifest's sidecars, inside the consented payload; present only when it has some. */
    sidecars?: Array<IAppManifestSidecar>;
    /** The manifest's volumes, inside the consented payload; present only when it has some. */
    volumes?: Array<IAppManifestVolume>;
    /**
     * What the app says it is, as its manifest states it.
     *
     * Sent along so the core is told the same thing whichever way it asked: over the endpoint, or by
     * reading the manifest out of an image that has not been started. That symmetry is what lets a
     * app be identified before it has ever run, or without it running on this machine at all.
     */
    manifest?: IAppManifest;
    /** The app's icon, riding along like the manifest — identity, outside the consented payload. */
    icon?: IAppIcon;
    /** The images the release notes reference, riding along like the icon — illustration, outside the consented payload. */
    releaseImages?: Array<IAppReleaseImage>;
}

/**
 * What the core answers when an operator reviews an installation or an update.
 *
 * The manifest as the app delivered it, plus what only the core can add: the release notes for
 * exactly this step, already parsed, and — on an update — the two versions the step spans. The raw
 * `releases` array does not travel on; an app ships its whole history and the operator is being
 * asked about one step of it.
 */
export interface IAppReviewData extends Omit<IAppInstallationData, "releases"> {
    /** Notes for the versions an update covers, newest first. Empty on an install, and when the app ships none. */
    releaseNotes?: Array<IParsedAppRelease>;
    /** The package-shipped images those notes reference — only the ones this step's notes use. */
    releaseImages?: Array<IAppReleaseImage>;
    /** The version being installed. Only on an update. */
    version?: string;
    /** The version the configuration is at. Only on an update, and undefined before the first one. */
    installedVersion?: string;
    /**
     * What installing each delivered config object would actually do, by hid.
     *
     * An app ships its bundle as state, and the core derives idempotent operations from it — so
     * on an update most of what is delivered changes nothing, and a list of the package alone says
     * nothing about the size of the step. Computed against this instance at the moment of the
     * review, and therefore deliberately outside what the consent checksum covers: that one records
     * agreement to what the *app* delivers, which must not depend on what happens to be
     * installed here.
     */
    changes?: Array<IConfigChange>;
    /**
     * Every feature the package ships, with its state on this instance and whether this run
     * delivers it. Present only when the package has features.
     */
    features?: Array<IAppReviewFeature>;
    /** The cores of the package that declare `requires`, each entry resolved. Present only when one does. */
    requirements?: Array<IAppReviewCoreRequirements>;
    /**
     * The features of other installed apps this run switches on too, per app, dependency first.
     * Nothing of those apps is written by the review. Present only when the run switches one on.
     */
    alsoActivates?: Array<IAppCoActivation>;
}

/**
 * How this instance meets one entry of a `requires` list.
 * - `delivered`: this run delivers the unit: an own core, or an own feature that is on.
 * - `activatesAlso`: an own feature that is off; this run switches it on with the unit that needs it.
 * - `installed`: a unit this package does not deliver and this instance has: the core of a bundle
 *   that is present, or a feature whose yml lies live in its bundle.
 * - `coActivated`: a feature that another installed app delivers; this run switches it on in that
 *   app (`app`).
 * - `otherApp`: a feature that another installed app may deliver. A review of a feature that is off
 *   shows this without reading the packages of other apps.
 * - `refused`: the entry cannot be met; `problem` says why and what to do.
 */
export type AppRequirementState = 'delivered' | 'activatesAlso' | 'installed' | 'coActivated' | 'otherApp' | 'refused';

/** One entry of a `requires` list as the review shows it: the entry as the package states it, resolved. */
export interface IAppReviewRequirement extends IRequirement {
    /** How this instance meets the entry. */
    state: AppRequirementState;
    /** The hid of the other app that delivers the feature: for `coActivated`. */
    app?: string;
    /** The line that refuses the entry: for `refused`. */
    problem?: string;
}

/** A core of the package that declares `requires`, with its entries resolved. */
export interface IAppReviewCoreRequirements {
    /** The hid of the bundle whose core declares the list. */
    bundle: string;
    requires: Array<IAppReviewRequirement>;
}

/**
 * What a run switches on in another installed app, as the review of the run shows it: one entry per
 * app, also when the run applies it in two parts.
 */
export interface IAppCoActivation {
    /** The hid of the other app. */
    app: string;
    label: string;
    /** The version of the other app whose consented package delivers the features. */
    version: string;
    /**
     * The hids of the units of the run that need it: of the reviewed package, or of another app the
     * run switches on (listed here too). Each a Feature hid, or the Bundle hid of a core.
     */
    neededBy: Array<string>;
    /** The features of the other app's package, with their state and whether this run delivers them. */
    features: Array<IAppReviewFeature>;
    /** The documents this run applies again in the other app: its activation selection. */
    configurations: NonNullable<IAppInstallationData["configurations"]>;
    /** What applying each of those documents would do: `changes[i]` belongs to `configurations[i]`. */
    changes: Array<IConfigChange>;
}

/**
 * The state of a feature of a package on this instance.
 * - `installed`: its feature yml lies in the configuration tree and is not marked deleted.
 * - `alreadyThere`: it is not installed, but an object it owns already lies on the instance.
 *   The delivery adopts it.
 * - `off`: it is not installed. The operator can switch it on.
 * - `markedDeleted`: its feature yml lies in the tree marked deleted. It is never delivered.
 */
export type AppFeatureState = 'installed' | 'alreadyThere' | 'off' | 'markedDeleted';

/** One feature of a package, as a review shows it. */
export interface IAppReviewFeature {
    /** The hid of the feature. */
    hid: string;
    /** The hid of the bundle the feature belongs to. */
    bundle: string;
    name: string;
    label: string;
    description?: string;
    /** Whether an install review offers the feature switched on. */
    enabledByDefault: boolean;
    /** The units the feature needs, as the package states them, each with how this instance meets it. */
    requires: Array<IAppReviewRequirement>;
    state: AppFeatureState;
    /** Whether the run this review describes delivers the feature. */
    selected: boolean;
    /**
     * The units of the package that switch the feature on although it is off and not chosen: the
     * hid of each requiring feature, or the Bundle hid of a requiring core. Present only then.
     */
    requiredBy?: Array<string>;
}

/** What the operator decides at an install, next to the consent. */
export interface IAppInstallOptions {
    /** The choice for the optional sidecars, by name. A sidecar without an entry follows its default. */
    sidecars?: Record<string, boolean>;
    /**
     * `false`: the default user role does not get the permissions the app asks for it
     * (`userRolePermissions`). Left out or true, a first install grants them.
     */
    userRolePermissions?: boolean;
    /**
     * The hids of the features to switch on. Left out, the features that are on by default are
     * switched on. An empty list chooses none. Either way the run still switches on the features
     * whose objects are already there, and what the chosen, installed or already-there units
     * require.
     */
    features?: Array<string>;
}

/** What the operator decides at an update, next to the consent. */
export interface IAppUpdateOptions {
    /**
     * The hids of the features to switch on. Left out or empty, no feature is chosen. The update
     * still switches on the features whose objects are already there, and what the chosen,
     * installed or already-there units require, including the needs the new version adds.
     */
    features?: Array<string>;
}

/** The answer of the later activation of features (POST /api/apps/:id/features). */
export interface IAppFeatureActivation {
    /** The hids of the features the activation switched on: those it delivered that were not installed before. */
    activated: Array<string>;
    /** The features it switched on in other installed apps, per app, dependency first. Present only when it did. */
    alsoActivated?: Array<{ app: string; features: Array<string> }>;
}

export interface IAppInstallationResponse {
    installed: boolean;
    user: string;
    password: string;
    apiKey: string;
    apiSecret: string;
}

export interface IAppTaskResponse<D> {
    data: D;
    percentage?: number;
    done: boolean;
}

/** Payload returned by an app's auto-registered GET /health. */
export interface IAppHealth {
    status: "ok";
    name: string;
    version: string;
    /** Process uptime in seconds. */
    uptime: number;
    timestamp: string;
}

/** API → UI shape for an on-demand health probe of a registered app.
 *  `online: false` carries a human-readable `message` describing why the
 *  probe failed (unreachable, timeout, bad status). */
export interface IAppHealthStatus {
    online: boolean;
    message?: string;
    health?: IAppHealth;
    checkedAt: string;
}

export interface IAppTask {
    name: string;
    title: string;
    path: string;
    confirmDialogTitle?: string;
    confirmDialogText?: string;
    confirmDialogButtonText?: string;
}

/**
 * An app's public api through herp Cloud: `<slug>.cloud.herp.app/<prefix>/<path>` reaches the app's
 * `/apps/<app>/api/<path>`. The prefix follows `isCloudAppPrefix` (herp-types/cloud).
 */
export interface IAppPublicApi {
    prefix: string;
}
