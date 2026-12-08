import type { IAppInstallationData } from "../IApp.js";
import type { IAppMigration } from "../IMigration.js";
import { FEATURE_HID_PREFIX, FEATURE_TYPE } from "../IFeature.js";
import { hidPattern } from "../hid/index.js";

/**
 * @file The rules of the key `feature` on the migrations of an app package, checked against the
 * package alone. A migration's `feature` is a Feature hid that names a feature yml of the package,
 * in the bundle of the migration (checked only where the package ships that bundle's yml; the core
 * checks the rest against the instance). An operation never carries `feature`, and no operation
 * writes a feature. The wording is the core's, so the author reads the same line the operator would.
 */

type DeliveredConfigurations = NonNullable<IAppInstallationData["configurations"]>;

/** The operations that write a feature document. A feature is installed by the selection only. */
const FEATURE_ACTIONS: ReadonlySet<string> = new Set([`ensure${FEATURE_HID_PREFIX}`, `remove${FEATURE_HID_PREFIX}`]);

const FEATURE_HID = hidPattern(FEATURE_HID_PREFIX);

interface IPackageFeature {
    name: string;
    /** The hid of the bundle the feature yml names. */
    bundle: string;
}

/**
 * Every line on which the migrations break the rules of `feature`, each prefixed with the
 * migration's label and version. Empty when all is well.
 */
export function migrationFeatureProblems(migrations: ReadonlyArray<IAppMigration>, configurations: DeliveredConfigurations): string[] {
    const bundleNames = new Map<string, string>();
    const features = new Map<string, IPackageFeature>();
    for (const configuration of configurations) {
        const hid = configuration._hid;
        if (typeof hid !== "string") continue;
        if (configuration.type === "bundle" && typeof configuration.name === "string" && !bundleNames.has(hid)) {
            bundleNames.set(hid, configuration.name);
        }
        if (configuration.type === FEATURE_TYPE) {
            features.set(hid, { name: String(configuration.name ?? hid), bundle: String(configuration.bundle ?? "") });
        }
    }

    const problems: string[] = [];
    for (const migration of migrations) {
        const prefix = `${migration.label} (${migration.version}): `;
        const ofFeature = featureProblemOf(migration, features, bundleNames);
        if (ofFeature) problems.push(prefix + ofFeature);

        for (const operation of migration.operations ?? []) {
            if (FEATURE_ACTIONS.has(operation.action)) {
                problems.push(`${prefix}"${operation.action}" writes a feature — a feature is installed by the selection only`);
                continue;
            }
            if (operation.params?.feature !== undefined) {
                problems.push(`${prefix}"${operation.action}" carries feature, which no app migration may ship — the delivered configuration says what a document belongs to`);
            }
        }
    }
    return problems;
}

/** What is wrong with the feature one migration names, if anything. */
function featureProblemOf(migration: IAppMigration, features: ReadonlyMap<string, IPackageFeature>, bundleNames: ReadonlyMap<string, string>): string | undefined {
    const feature: unknown = migration.feature;
    if (feature === undefined) return undefined;
    if (typeof feature !== "string" || !FEATURE_HID.test(feature)) {
        return `feature "${String(feature)}" is no Feature hid`;
    }
    const delivered = features.get(feature);
    if (!delivered) {
        return `feature ${feature} is no feature this package delivers`;
    }
    const bundleName = bundleNames.get(delivered.bundle);
    if (bundleName !== undefined && bundleName !== String(migration.bundle)) {
        return `feature "${delivered.name}" belongs to bundle "${bundleName}", not to "${migration.bundle}" — a migration runs in the bundle of its feature`;
    }
    return undefined;
}
