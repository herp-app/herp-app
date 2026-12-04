import type { IDeliveryInstance, IDeliverySelection } from '../../features/deliverySelection.js';
import type { DeliveredDocument, IDeliveryUnit } from '../../features/deliveryUnits.js';
import type { IAppInstallation } from '../package/consent.js';

/**
 * @file The contracts of a delivery across apps, types only. A plan of a run gets a delivery
 * context. Through it the plan reads the instance at most once per run, finds the apps whose
 * manifest names a bundle, and reads the package of such an app under its consent. The plan answers
 * the selection of the running app, the activations of other apps it needs first (coActivations,
 * dependency first), and the unit scope. The validation of the run checks references and migration
 * targets against that scope, which also says whether the lines of the strict reference check
 * refuse the run.
 */

/** An app the core knows, as a delivery context lists it for a bundle. */
export interface IOtherAppRecord {
    /** The hid of the app. */
    hid: string;
    label: string;
    /** The bundle hid its manifest names. */
    bundle: string;
    installed: boolean;
    /**
     * Its run lock is held by another run. Only a context of a run sets it, when it cannot take the
     * lock of the app at once. A review takes no lock and never sets it.
     */
    busy?: boolean;
}

/** The package of another app as its consent covers it. */
export interface IOtherAppPackage {
    app: IOtherAppRecord;
    /** The installed version, the one the consent was recorded under. */
    version: string;
    installation: IAppInstallation;
}

/**
 * A package of another app that a run cannot use: it no longer matches the consent, or it cannot
 * be read. The line names the app and says what to do.
 */
export interface IRefusedPackage {
    refused: string;
}

/** What a plan of a run reads besides the package: the instance and the other apps. */
export interface IDeliveryContext {
    /** The hid of the app whose run plans. appsOfBundle leaves it out. */
    readonly runner: string;
    /**
     * The instance as this run sees it. The first call reads it, every later call answers the same,
     * also for the plans of other apps in the same run.
     */
    instance(): Promise<IDeliveryInstance>;
    /** The apps whose manifest names the bundle, installed or not, the runner left out. It answers at once. */
    appsOfBundle(bundle: string): ReadonlyArray<IOtherAppRecord>;
    /** The package of an installed app under its consent, or the line that refuses it. */
    consentedPackage(app: IOtherAppRecord): Promise<IOtherAppPackage | IRefusedPackage>;
}

/** The activation of another app that a plan needs first. */
export interface ICoActivation {
    /** The hid of the other app. */
    app: string;
    label: string;
    /** The version its consent covers. */
    version: string;
    /** The bundle hid its manifest names. */
    bundle: string;
    /** Its package under its consent. */
    installation: IAppInstallation;
    /** The plan of its 'activate' run that switches on the needed features. */
    plan: IDeliveryPlan;
    /**
     * The units of the run that need it: of the package of the run, or of another app the run
     * switches on. Each a Feature hid, or the Bundle hid of a core.
     */
    neededBy: Array<string>;
}

/** What the validation of a run checks references and migration targets against. */
export interface IUnitScope {
    /** The bundle hid the manifest of the running app names. */
    ownBundle: string;
    /**
     * The unit a hid belongs to: a unit of the package, of a co-activated selection or of the tree;
     * 'system' for a system object; undefined when nobody knows the hid.
     */
    unitOf(hid: string): IDeliveryUnit | 'system' | undefined;
    /**
     * The units `unit` may point at or dock into: itself, its core, and every unit its requires
     * reach. Each as `<bundle hid>|<feature hid or ''>`, the key of unitKey in deliveryUnits.ts.
     */
    allowedUnits(unit: IDeliveryUnit): ReadonlySet<string>;
    /** A unit as a line names it: `the core of "<bundle>"` or `feature "<feature>"`, names JSON-escaped. */
    unitName(unit: IDeliveryUnit): string;
    /** The documents the other apps of the run deliver before it: their selections, dependency first. */
    coDelivered: ReadonlyArray<DeliveredDocument>;
    /**
     * Whether the lines of the strict reference check refuse this run (strictLinesRefuse in
     * deliverySelection.ts). Where they do not, the run goes on and writes them as warnings.
     */
    strictRefuses: boolean;
}

/** What a run delivers: the selection of the running app, the activations it needs first, and its scope. */
export interface IDeliveryPlan extends IDeliverySelection {
    /** The activations of other apps, dependency first: an app another one needs comes before it. */
    coActivations: Array<ICoActivation>;
    scope: IUnitScope;
}
