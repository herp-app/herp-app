import type { IParsedAppRelease } from './IAppRelease.js';
import type { IAppMigration } from './IMigration.js';

/**
 * @file The herp core's own identity, the system-shipped landing surfaces, and its update mechanics.
 *
 * The core is deliberately NOT an app record: it has no register endpoint, no app
 * user, nothing to uninstall. What it shares with apps is the package contract — a
 * `manifest.yml` carrying its identity and version, `releases/<version>.md` notes, versioned
 * migrations — and the version-not-digest update semantics. This file collects the core's reserved
 * hid, the hids of the dashboards/menus the core ships as system configuration (System, Admin,
 * Home), and the thin type surface the `/api/system/*` routes and the web's pinned card talk
 * through.
 */

/**
 * The reserved identity the core's own manifest carries.
 *
 * Shaped like an app hid because `parseManifest` validates the shape, but never registrable:
 * `registerApp` refuses duplicate hids, and the apps list pins the core card by
 * contract, not by record.
 */
export const CORE_APP_HID = 'App.6b0000000000000000000001';

/**
 * The System Manager — a real system-configured dashboard the admin "System" menu links to.
 *
 * Rendered through the normal dashboard path; the web contributes code widgets (version, update)
 * as slot overrides keyed by this hid, and later functions and metrics extend it the herp way:
 * more slots, more placements, all configuration.
 */
export const SYSTEM_DASHBOARD_HID = 'Dashboard.6b0000000000000000000201';

/** The admin "System" menu — a system configuration served over /menus like any other menu. */
export const SYSTEM_MENU_HID = 'Menu.6b0000000000000000000203';

/**
 * The Admin Overview dashboard — the admin landing page ("Administration" menu), a real
 * system-configured dashboard. Config cards (onboarding text, latest-changes view) ship in the
 * dashboard; the live overview cards (KPIs, services, quick-lists, broadcast) are web code
 * widgets contributed as slot overrides keyed by this hid.
 */
export const ADMIN_DASHBOARD_HID = 'Dashboard.6b0000000000000000000301';
/** The layout the Admin Overview dashboard mounts (code-registered like the dashboard). */
export const ADMIN_DASHBOARD_LAYOUT_HID = 'Layout.6b0000000000000000000302';

/**
 * The Home dashboard — the default landing page the "Home" menu points to. A real
 * system-configured dashboard: a time-of-day greeting on top and the two built-in activity views
 * (Latest changes, Latest comments) side by side. Shipped as a default; an installation may
 * override it like any configuration.
 */
export const HOME_DASHBOARD_HID = 'Dashboard.6b0000000000000000000401';
/** The layout the Home dashboard mounts (code-registered like the dashboard). */
export const HOME_DASHBOARD_LAYOUT_HID = 'Layout.6b0000000000000000000402';
/**
 * The Home menu — the primary menu of the default persona, the one every user works in. An APP
 * parents a group here only for something every user opens in daily work; everything an admin sets
 * up docks under `SETUP_MENU_HID`. The rule is the same as there: one collapsing group per app, its
 * entries below it, never an entry directly.
 */
export const HOME_MENU_HID = 'Menu.6058c25d2b7824c9382005c7';

/**
 * The Setup area — where ADMINS set things up that are not system operation: document templates and
 * the stationery they print on, carriers, AI tasks. Its own persona, so the Administration menu
 * stays about running the installation, and apps have one place to dock their configuration areas
 * (`SETUP_MENU_HID`) instead of reaching into a customer's menu tree.
 */
export const SETUP_DASHBOARD_HID = 'Dashboard.6b0000000000000000000501';
/** The layout the Setup dashboard mounts (code-registered like the dashboard). */
export const SETUP_DASHBOARD_LAYOUT_HID = 'Layout.6b0000000000000000000502';
/**
 * The Setup menu — the persona's primary menu. An APP parents its own collapsing group here
 * (one group per app, its entries below it), never an entry directly: a first-level entry only
 * collapses, the level below it is where a menu becomes clickable. What every user opens in daily
 * work goes under `HOME_MENU_HID` instead.
 */
export const SETUP_MENU_HID = 'Menu.6b0000000000000000000503';
/** The Setup persona (see SETUP_DASHBOARD_HID). */
export const SETUP_PERSONA_HID = 'Persona.6b0000000000000000000504';

/** What the running core knows about itself. */
export interface ICoreVersionInfo {
    /**
     * The running core's version — from its own `manifest.yml` (in the image) or package.json
     * (dev fallback). Absent when neither could be read; everything version-keyed (updates,
     * migrations, release notes) is then disabled and the UI says so instead of guessing.
     */
    version?: string;
    /**
     * Whether the core found its own container over the runtime and can therefore manage its own
     * update. False for a host-run core (dev), a `provider: none` instance, or when the container
     * could not be identified — the card then still shows the version but updates are the
     * operator's, outside herp.
     */
    managed: boolean;
    /** The image reference the core follows for updates (its own container's, unless overridden). */
    image?: string;
}

/** The pinned card's one answer: who the core is, and whether something newer waits. */
export interface ICoreUpdateStatus extends ICoreVersionInfo {
    /**
     * A newer version waiting on the followed image reference as it lies on this host — discovery
     * (the sweep or an explicit check) pulls, this only compares. Absent when up to date, not
     * managed, or the image carries no readable manifest.
     */
    pending?: { version: string };
    /** The active or most recent update run — what the wizard resumes on and reports from. */
    run?: ICoreUpdateRun;
}

/**
 * A core update run's life: `reviewed` (consent armed) → `migrating` (the candidate boots the new
 * version and applies its migrations) → `swapping` (the updater replaces the container) →
 * `done` | `failed`. The run outlives the process on purpose — the *new* core closes it at boot,
 * which is the only place "the swap worked" can be told from "the old version came back".
 */
export type CoreUpdateRunState = 'reviewed' | 'migrating' | 'swapping' | 'done' | 'failed';

/** One core update run, as the journal records it (the consent checksum stays server-side). */
export interface ICoreUpdateRun {
    fromVersion: string;
    toVersion: string;
    state: CoreUpdateRunState;
    error?: string;
    startedAt: string;
    finishedAt?: string;
}

/** What a core update review answers — the operator's decision basis, read from the new image. */
export interface ICoreUpdateReview {
    /** The pending version this review (and the armed consent) is bound to. */
    version: string;
    /** What runs today — the lower bound of the notes and migration ranges. */
    installedVersion: string;
    /** The release notes of the whole jump, newest first. */
    releaseNotes: Array<IParsedAppRelease>;
    /** The shipped migrations the candidate will actually run, in order. */
    migrations: Array<IAppMigration>;
}
