import * as Fs from "node:fs";
import * as Path from "node:path";
import type Mongoose from "mongoose";
import type { IMigration } from "herp-types";
import type { SystemLogVariant } from "../systemLogMessages/SystemLogMessageError.js";
import type { GuardedType } from "../permissions/guardedTypes.js";
import { parseMigrations } from "herp-types/app";
import { IDENTITY_PERMISSION_SCHEMA, grantSchemaCovers, isAdministratorEntry, isAdministratorGrant, isIdentityGrant } from "herp-types/utils";
import MongoAdapter from "../../adapters/MongoAdapter.js";
import MigrationService from "../migrations/MigrationService.js";
import { runDatabaseScript } from "../migrations/runDatabaseScript.js";
import CoreIdentityService from "../coreUpdate/CoreIdentityService.js";
import { CORE_APP_ROOTS, isUpdateCandidateBoot } from "../coreUpdate/coreBoot.js";
import { appMigrationKey } from "../apps/configuration/applyAppMigrations.js";
import SystemLogMessageService from "../systemLogMessages/SystemLogMessageService.js";
import { GUARDED_TYPES } from "../permissions/guardedTypes.js";
import { consoleError, consoleLog, consoleWarn } from "../utils/helper.js";

/**
 * @file Security reconciliation on a release's first normal boot: redacts credentials in the
 * change history once more and writes the one-time security review of the installation's roles
 * to the system log (see SecurityReconciliation).
 */

type Db = Mongoose.mongo.Db;

/**
 * The core migration that carries the credential-history redaction into an installation updating
 * past 0.8.6. Its databaseScript is run once more by every release's first normal boot.
 */
const HARDENING_MIGRATION = Path.join("migrations", "0001__scrub-credential-history.migration.yml");
/** The security review is written once per installation, whatever release crosses the hardening. */
const AUDIT_KEY = "herp:security-audit:v1";

const API_KEY_SCHEMA: GuardedType = "Content__system__userApiKeys";
const WRITE_ACTIONS = ["create", "update", "delete", "all"];

/**
 * What the shipped scrub script reports. It mirrors ICredentialHistoryScrubResult of
 * migrations/0001__scrub-credential-history.script.ts, which the build cannot import: the
 * migrations folder lies outside the compiled sources (rootDir src).
 */
export interface ICredentialScrubResult {
    versions: number;
    snapshots: number;
    snapshotsScanned: boolean;
}

function isCredentialScrubResult(value: unknown): value is ICredentialScrubResult {
    if (typeof value !== "object" || value === null) {
        return false;
    }
    const result = value as Record<string, unknown>;
    return typeof result.versions === "number" && typeof result.snapshots === "number" && typeof result.snapshotsScanned === "boolean";
}

/** The shipped hardening migration: its tracker key and the resolved path of its databaseScript. */
interface IHardeningMigration {
    key: string;
    scriptPath?: string;
}

/** The roles an operator should look at after the security update. */
export interface ISecurityAudit {
    /** Roles holding the allowed Special/admin entry, with the number of users holding them. */
    administratorRoles: Array<{ title: string; holders: number }>;
    /** Roles with a Special entry other than admin: it now covers exactly its own flag. */
    narrowedSpecialRoles: string[];
    /** Roles with deny entries: a denied Special/admin entry no longer counts at all. */
    denyRoles: string[];
    /** Non-admin roles with write grants on users, roles, tenants, api keys or device sessions. */
    identityWriteRoles: string[];
    /**
     * Non-admin roles granting `System__identity: manage` explicitly (see `isIdentityGrant`): they
     * write users and roles, so they can give themselves any role.
     */
    identityManagerRoles: string[];
    /**
     * Non-admin roles whose broader grant (such as `System: all`) matches `System__identity` without
     * naming it. For information: such a grant does not confer identity management.
     */
    broadSystemGrantRoles: string[];
    /** Roles whose createdFields override covers creates only (updates no longer replay it). */
    createOnlyCreatedFieldsRoles: string[];
    /** Non-admin roles that could read api-key secrets before the update. */
    secretReaderRoles: string[];
}

export interface ISecurityReconciliationResult {
    /** The tracker key the redaction of this version is recorded under. */
    key: string;
    /** The redaction, undefined when it was already done or the shipped script could not be found or failed. */
    scrub?: ICredentialScrubResult;
    /** The security review, only on the boot that first brings an existing installation past the hardening. */
    audit?: ISecurityAudit;
    /** The history of both stores is redacted for this version. Otherwise the next boot retries. */
    complete: boolean;
}

/** A role permission entry as stored; nothing about it is trusted to be well-formed. */
interface IStoredPermission {
    type?: unknown;
    schema?: unknown;
    fields?: unknown;
    actions?: unknown;
}

interface IStoredRole {
    _id: unknown;
    title?: unknown;
    permissions?: unknown;
}

function stringList(value: unknown): string[] {
    return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];
}

function permissionsOf(role: IStoredRole): IStoredPermission[] {
    return Array.isArray(role.permissions)
        ? role.permissions.filter((entry): entry is IStoredPermission => typeof entry === "object" && entry !== null)
        : [];
}

/** The id part of a stored reference (ObjectId, hex, or hid string). */
function idOf(reference: unknown): string {
    const raw = String(reference);
    return raw.includes(".") ? raw.slice(raw.lastIndexOf(".") + 1) : raw;
}

/** Whether a stored `schema` covers `target` as PermissionChecker reads it: by whole `__` segments, a regular expression anchored alike. */
function schemaCovers(schema: unknown, target: string): boolean {
    if (typeof schema !== "string" || schema === "" || schema.startsWith("Special")) {
        return false;
    }
    try {
        return grantSchemaCovers(schema, target);
    } catch {
        return schema === target;
    }
}

function hasAnyAction(entry: IStoredPermission, actions: ReadonlyArray<string>): boolean {
    return stringList(entry.actions).some((action) => actions.includes(action));
}

/**
 * Security reconciliation, on the first normal boot of a release.
 *
 * The shipped migration 0001 redacts credentials in the change history when an installation
 * updates past 0.8.6. On the reviewed update road it runs on the candidate, while the old core
 * keeps serving and keeps writing history the old way, so the first normal boot of the new core
 * redacts once more. The redaction is idempotent and cheap, and it is recorded per version under
 * `herp:security:v1@<version>` only once the history of both stores is redacted, so a boot that
 * could not reach the versions store tries again. Every failure and every incomplete redaction is
 * written to the system log: an unattended boot has no operator at the console.
 *
 * The security review is a different matter: it is written once per installation, on the boot
 * that first brings an existing installation past the hardening, which is when core migration
 * 0001 is on record. It tells the operator which roles changed meaning with the permission fixes,
 * and whether api-key secrets were readable before. A fresh installation has nothing to review,
 * and a later release must not repeat advice that no longer holds, so neither writes it. The
 * review is recorded under `herp:security-audit:v1` right after it is written.
 *
 * Nothing about a role is rewritten and nothing is backfilled; the message only reports. An
 * update candidate never runs any of it.
 */
class SecurityReconciliation {
    private static instance: SecurityReconciliation;

    public static getInstance(): SecurityReconciliation {
        if (!SecurityReconciliation.instance) {
            SecurityReconciliation.instance = new SecurityReconciliation();
        }
        return SecurityReconciliation.instance;
    }

    /** The tracker key of the running version. */
    public trackerKey(): string {
        return `herp:security:v1@${CoreIdentityService.getInstance().version ?? "unversioned"}`;
    }

    /**
     * The tracker key core migration 0001 is recorded under once it ran (see applyCoreMigrations);
     * undefined when the core does not ship it.
     */
    public hardeningMigrationKey(appRoots: Array<string> = CORE_APP_ROOTS): string | undefined {
        return this._hardeningMigration(appRoots)?.key;
    }

    /**
     * Core migration 0001 as shipped next to the core: its tracker key, and its databaseScript
     * resolved against the yml the way the migration executor resolves it. Undefined when the core
     * does not ship it; throws when the yml cannot be read.
     */
    private _hardeningMigration(appRoots: Array<string>): IHardeningMigration | undefined {
        const file = appRoots.map((root) => Path.join(root, HARDENING_MIGRATION)).find((candidate) => Fs.existsSync(candidate));
        if (!file) {
            return undefined;
        }
        const [migration] = parseMigrations([{ name: Path.basename(file), content: Fs.readFileSync(file, "utf8") }]);
        if (!migration) {
            return undefined;
        }
        const scriptPath = migration.operations.find((operation) => operation.action === "databaseScript")?.params.scriptPath;
        return {
            key: appMigrationKey("herp", migration),
            scriptPath: scriptPath ? Path.resolve(Path.dirname(file), scriptPath) : undefined,
        };
    }

    /**
     * Redact the credential history unless this version already did, and write the security
     * review on the boot that first brings an existing installation past the hardening. An update
     * candidate does neither.
     *
     * @returns what was done, or undefined when nothing was due
     */
    public async run(options?: { appRoots?: Array<string> }): Promise<ISecurityReconciliationResult | undefined> {
        if (isUpdateCandidateBoot()) {
            return undefined;
        }
        const appRoots = options?.appRoots ?? CORE_APP_ROOTS;
        const key = this.trackerKey();
        const tracker = MigrationService.getInstance().tracker;
        const scrubDue = !(await tracker.isApplied(key));
        const auditDue = !(await tracker.isApplied(AUDIT_KEY)) && (await this._crossedHardening(appRoots));
        if (!scrubDue && !auditDue) {
            return undefined;
        }

        const db = MongoAdapter.getInstance().getNativeDb();
        const scrub = scrubDue ? await this._scrubCredentialHistory(db, appRoots) : undefined;
        const complete = !scrubDue || scrub?.snapshotsScanned === true;
        if (scrubDue && complete) {
            await tracker.markApplied(this._trackerRecord(key, "Security reconciliation: credential history"));
        }

        let audit: ISecurityAudit | undefined;
        if (auditDue) {
            audit = await this._audit(db);
            this._report(audit, scrubDue, scrub);
            await tracker.markApplied(this._trackerRecord(AUDIT_KEY, "Security review after the hardening update"));
        } else if (!complete) {
            this._log("warning", `Security reconciliation: the credential history is not fully redacted yet (${scrub ? "the versions store is not connected" : "the redaction failed, see the error logged before"}); the next boot tries again.`);
        }
        return { key, scrub, audit, complete };
    }

    /** Whether this installation came from a core below the hardening: core migration 0001 is on record. */
    private async _crossedHardening(appRoots: Array<string>): Promise<boolean> {
        let key: string | undefined;
        try {
            key = this.hardeningMigrationKey(appRoots);
        } catch (error) {
            this._log("error", `Security reconciliation: ${HARDENING_MIGRATION} could not be read; the security review is skipped`, error);
            return false;
        }
        return key !== undefined && await MigrationService.getInstance().tracker.isApplied(key);
    }

    private _trackerRecord(key: string, label: string): IMigration {
        return { _mid: key, source: "herp-core", sequence: 0, bundle: "herp", label, operations: [] };
    }

    /**
     * Runs the databaseScript of the shipped hardening migration against both stores; undefined
     * when the migration or its script is missing, or the script fails. Each of those is logged,
     * and the next boot tries again.
     */
    private async _scrubCredentialHistory(db: Db, appRoots: Array<string>): Promise<ICredentialScrubResult | undefined> {
        try {
            const scriptPath = this._hardeningMigration(appRoots)?.scriptPath;
            if (!scriptPath || !Fs.existsSync(scriptPath)) {
                this._log("error", `Security reconciliation: the redaction script of ${HARDENING_MIGRATION} was not found next to the core; the history was not redacted`);
                return undefined;
            }
            const result = await runDatabaseScript(scriptPath, db);
            if (!isCredentialScrubResult(result)) {
                this._log("error", `Security reconciliation: ${scriptPath} reported no redaction result; the history counts as not redacted`);
                return undefined;
            }
            return result;
        } catch (error) {
            this._log("error", "Security reconciliation: redacting the credential history failed", error);
            return undefined;
        }
    }

    /**
     * A diagnostic of the reconciliation, in the system log and on the console: an unattended boot
     * has no operator at the console, and a redaction that failed unseen looks like one that
     * succeeded. Writing the log never fails the reconciliation.
     */
    private _log(variant: SystemLogVariant, message: string, error?: unknown): void {
        const print = variant === "error" ? consoleError : consoleWarn;
        if (error === undefined) {
            print(message);
        } else {
            print(message, error);
        }
        try {
            SystemLogMessageService.getInstance().log({
                message: error instanceof Error ? `${message}: ${error.message}` : message,
                variant,
                source: "server",
                category: "administration",
                details: error instanceof Error ? error.stack : undefined,
            });
        } catch {
            // Logging is bookkeeping.
        }
    }

    /** Reads the stored roles and users directly: the audit must see every role as it is stored. */
    private async _audit(db: Db): Promise<ISecurityAudit> {
        const roles = await db.collection("system__roles").find({ deleted: { $ne: true } }).toArray() as unknown as IStoredRole[];
        const users = await db.collection("system__users").find({ deleted: { $ne: true } }, { projection: { roles: 1 } }).toArray();

        const audit: ISecurityAudit = {
            administratorRoles: [],
            narrowedSpecialRoles: [],
            denyRoles: [],
            identityWriteRoles: [],
            identityManagerRoles: [],
            broadSystemGrantRoles: [],
            createOnlyCreatedFieldsRoles: [],
            secretReaderRoles: [],
        };

        for (const role of roles) {
            const title = typeof role.title === "string" && role.title !== "" ? role.title : idOf(role._id);
            const entries = permissionsOf(role);
            const isAdmin = entries.some(isAdministratorGrant);

            if (isAdmin) {
                const roleId = idOf(role._id);
                const holders = users.filter((user) => Array.isArray(user.roles) && user.roles.some((reference: unknown) => idOf(reference) === roleId)).length;
                audit.administratorRoles.push({ title, holders });
            }
            if (entries.some((entry) => entry.schema === "Special" && !isAdministratorEntry(entry))) {
                audit.narrowedSpecialRoles.push(title);
            }
            if (entries.some((entry) => entry.type === "disallow")) {
                audit.denyRoles.push(title);
            }
            if (entries.some((entry) => entry.schema === "Special"
                && stringList(entry.fields).join(".") === "content.createdFields"
                && hasAnyAction(entry, ["create"])
                && !hasAnyAction(entry, ["update", "all"]))) {
                audit.createOnlyCreatedFieldsRoles.push(title);
            }
            if (isAdmin) {
                continue;
            }
            const grants = entries.filter((entry) => entry.type === "allow");
            if (grants.some((entry) => hasAnyAction(entry, WRITE_ACTIONS) && GUARDED_TYPES.some((schema) => schemaCovers(entry.schema, schema)))) {
                audit.identityWriteRoles.push(title);
            }
            // Identity management is granted explicitly only; a broader grant that merely matches
            // the schema (`System: all`) is listed for information, it confers nothing.
            if (grants.some(isIdentityGrant)) {
                audit.identityManagerRoles.push(title);
            } else if (grants.some((entry) => hasAnyAction(entry, ["manage", "all"]) && schemaCovers(entry.schema, IDENTITY_PERMISSION_SCHEMA))) {
                audit.broadSystemGrantRoles.push(title);
            }
            if (grants.some((entry) => hasAnyAction(entry, ["read", "all"])
                && schemaCovers(entry.schema, API_KEY_SCHEMA)
                && (stringList(entry.fields).length === 0 || stringList(entry.fields).includes("secret")))) {
                audit.secretReaderRoles.push(title);
            }
        }
        return audit;
    }

    /** One message for the operator, in the system log. */
    private _report(audit: ISecurityAudit, scrubDue: boolean, scrub: ICredentialScrubResult | undefined): void {
        const list = (titles: string[]) => (titles.length > 0 ? titles.join(", ") : "none");
        const failed = scrubDue && !scrub;
        const lines = [
            !scrubDue
                ? "Credential history: redacted."
                : scrub
                    ? `Credential history: credentials redacted in ${scrub.versions} version(s) and ${scrub.snapshots} snapshot(s)${scrub.snapshotsScanned ? "" : "; the versions store was not connected, its snapshots follow on a later boot"}.`
                    : "Credential history: NOT redacted (see the error logged before this review); the next boot tries again.",
            `Administrator roles: ${audit.administratorRoles.length > 0 ? audit.administratorRoles.map((role) => `${role.title} (${role.holders} user(s))`).join(", ") : "none"}.`,
            `Roles with a Special entry, which now grants exactly its own flag: ${list(audit.narrowedSpecialRoles)}.`,
            `Roles with deny entries (a denied administrator entry no longer counts): ${list(audit.denyRoles)}.`,
            `Roles whose write grants on users, roles, tenants, api keys or device sessions no longer apply; grant System__identity: manage to delegate identity management: ${list(audit.identityWriteRoles)}.`,
            `Roles that manage users, roles and tenants (an explicit System__identity: manage grant) and can therefore give themselves any role, the Admin role included: ${list(audit.identityManagerRoles)}.`,
            `Roles with a broader System grant such as System: all, which does not include managing users, roles and tenants; grant System__identity: manage explicitly where that is intended: ${list(audit.broadSystemGrantRoles)}.`,
            `Roles whose createdFields override covers creates only; tick update to keep replaying updatedBy and updatedAt: ${list(audit.createOnlyCreatedFieldsRoles)}.`,
            audit.secretReaderRoles.length > 0
                ? `Roles that could read api-key secrets before this update: ${list(audit.secretReaderRoles)}. Treat existing api keys as exposed and issue new ones for administrators and integrations.`
                : "No non-admin role could read api-key secrets before this update.",
        ];
        const attention = audit.identityWriteRoles.length + audit.identityManagerRoles.length + audit.secretReaderRoles.length + audit.createOnlyCreatedFieldsRoles.length > 0 || failed;
        SystemLogMessageService.getInstance().log({
            message: `Security review after the update to ${CoreIdentityService.getInstance().version ?? "this version"}${attention ? ": some roles need attention" : ""}`,
            variant: attention ? "warning" : "info",
            source: "server",
            category: "administration",
            details: lines.join("\n"),
        });
        consoleLog(`Security reconciliation done (${this.trackerKey()}).`);
    }
}

export default SecurityReconciliation;
