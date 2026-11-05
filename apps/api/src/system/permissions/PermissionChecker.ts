import type { IValues } from "../fields/BaseCollection.js";
import type { FieldPath } from "../schemas/ISchema.js";
import type { IFilter } from "../filters/Filter.js";
import type { IPermission } from "./Permission.js";
import type { Populate } from "../schemas/Population.js";
import type { IFieldReference } from "../fields/fields/FieldReference.js";
import type { IFieldMultiple } from "../fields/fields/FieldMultiple.js";
import type { IField } from "../fields/Field.js";
import type User from "../user/User.js";
import BaseCollection from "../fields/BaseCollection.js";
import SchemaService from "../schemas/SchemaService.js";
import SystemConfigurationService from "../configurations/SystemConfigurationService.js";
import { eachFieldDeep } from "../schemas/SchemaUtils.js";
import Role from "../user/Role.js";
import { allOf, hidOf, isOfType } from "../utils/helper.js";
import { sensitiveValuePaths } from "../utils/sensitiveValues.js";
import { withoutPaths, withValueAt } from "../utils/valuePaths.js";
import Permission from "./Permission.js";
import _ from 'lodash';
import { Query } from "mingo";
import { hidType } from "herp-types";
import { OWN_ACTIONS, grantSchemaCovers, isAdministratorEntry, isAdministratorGrant, isOwnAction, specialFlagSchema } from "herp-types/utils";
import { ownerFieldOf } from "./guardedTypes.js";

/**
 * @file Decides what a user's roles may do with a schema: which role entries are relevant to a
 * check (a grant covers its schema and the schemas below it by whole `__` segment, see
 * `grantSchemaCovers`; `Special` flags and the administrator grant by name), whether the roles
 * have access loosely or for one record, the record filter of a list, and which fields and
 * populated references stay hidden.
 */

/**
 * Who a check is made for. An own grant (readOwn, updateOwn, deleteOwn) reaches the records this
 * user owns (see `PermissionChecker._ownGrant`). A check made for nobody, without a subject or with
 * an empty hid, lets an own grant reach no record. A guard viewer (`viewerOf`) is a subject.
 */
export interface IPermissionSubject {
    readonly userHid: string;
}

/** The subject a user is for own grants (see IPermissionSubject). */
export function subjectOf(user: User): IPermissionSubject {
    return { userHid: user._hid.toString() };
}

/**
 * Whether a field holds references item by item: a referenceMultiple (one reference that may name
 * one of several types; older values are arrays) or a multiple field whose items are references,
 * like `users.roles`. eachFieldDeep never hands a multiple's items to its adjuster, so such a list
 * is recognised at the multiple field itself.
 */
function holdsReferenceItems(field: IField): boolean {
    if (field.fieldType === "referenceMultiple") {
        return true;
    }
    if (field.fieldType !== "multiple" || !isOfType<IFieldMultiple>(field, "items")) {
        return false;
    }
    const items = field.items;
    return typeof items === "object" && items !== null && (items.fieldType === "reference" || items.fieldType === "referenceMultiple");
}

/**
 * The type a populated reference names by its own `_hid` (`Content__shop__orders.<id>` →
 * `Content__shop__orders`). A `_hid` without an id part is taken as the type name itself, so such
 * an item is judged like any other — collapsed for a role that cannot read that name — and never
 * passes unjudged.
 */
function typeOfPopulated(item: IValues): string | undefined {
    if (!item._hid) {
        return undefined;
    }
    const hid = String(item._hid);
    return hidType(hid) || hid;
}

/** A populated item of a reference, with the read checker of the type its own `_hid` names. */
interface IPopulatedItem {
    readonly record: IValues;
    readonly reader: PermissionChecker;
    /** Whether the roles may read the item: its type, and the item itself where reading the type sets a condition on the record. */
    readonly readable: boolean;
}

export default class PermissionChecker {

    private _permissionToCheck: Permission;
    private _roles: Array<Role>;
    private _relevantPermissionsPerRole: Array<IPermission[]> = [];
    private _access: boolean | undefined = undefined;
    private _fullAccess: boolean | undefined = undefined;
    private _subject: IPermissionSubject | undefined;
    /** The actions of the check, an own action named by its base action (see the constructor). */
    private _checkedActions: string[];
    /** Per role, whether it has access at all (see hasAccess). */
    private _accessPerRole: boolean[] = [];
    /** Per role, whether its access reaches the whole record: the administrator grant or a fieldless allow decides it (see hasAccess). */
    private _wholeRecordPerRole: boolean[] = [];
    /**
     * Per role, the record filter of the allow that decides its access, if one does, narrowed by
     * the role's filtered disallows (see hasAccess and getFilter).
     */
    private _allowFilterPerRole: Array<IFilter["fields"] | undefined> = [];
    /** The filtered grants own grants stand for (see _ownGrant). */
    private _ownGrants = new WeakSet<IPermission>();
    /** The own grants made for nobody (see _ownGrant): they reach no record. */
    private _unowned = new WeakSet<IPermission>();


    constructor(permissionToCheck: Permission, roles: Array<Role>, subject?: IPermissionSubject) {
        this._permissionToCheck = permissionToCheck;
        this._roles = roles;
        this._subject = subject?.userHid ? subject : undefined;
        // A check of an own action asks for its base action: `all`, the base action and the own
        // action meet it, the own action on the subject's own records only.
        this._checkedActions = _.uniq((permissionToCheck.values.actions ?? []).map((action) => isOwnAction(action) ? OWN_ACTIONS[action] : action));

        this._getRelevantPermissions();
    }

    get fullAccess() {
        return this._fullAccess;
    }

    /**
     * Fetches all relevant permissions in roles that tackle permissionToCheck
     * @returns 
     */
    private _getRelevantPermissions() {
        // A check written in the `Special` shape names its flag like a grant does.
        const checkedFlag = this._permissionToCheck.values.schema === "Special"
            ? specialFlagSchema(this._permissionToCheck.values.fields)
            : this._permissionToCheck.values.schema;

        for (const [index, role] of this._roles.entries()) {
            this._relevantPermissionsPerRole[index] = [];
            if (!role.permissions) {
                continue;
            }

            for (const p of role.permissions) {
                if (p.schema === "Special") {
                    // The administrator grant is relevant to every check — when it is allowed.
                    // Set to `disallow` in the role editor it makes nobody an administrator, and
                    // it denies nothing either: it never named anything else.
                    if (isAdministratorEntry(p)) {
                        if (isAdministratorGrant(p)) {
                            this._relevantPermissionsPerRole[index].push(p);
                        }
                        continue;
                    }

                    // Every other Special entry is a flag, `Special__<fields>` (the createdFields
                    // override stored as ["content", "createdFields"] or ["content.createdFields"]).
                    // It counts for a check of exactly that flag with matching actions and is never
                    // a wildcard for other checks. Its fields are part of the name, not field paths,
                    // so it joins the checker in the flat shape app manifests declare
                    // (`Special__content__createdFields`) — a `disallow` then denies the flag.
                    const flag = specialFlagSchema(p.fields);
                    if (flag === checkedFlag && this._actionsMatch(p)) {
                        const flagGrant: IPermission = { ...p, schema: flag };
                        delete flagGrant.fields;
                        this._relevantPermissionsPerRole[index].push(flagGrant);
                    }
                    continue;
                }

                // Relevant when the entry covers the checked schema by whole segments:
                // `Content__ordermanagement__calculation` never reaches `…__calculationResult`.
                if (grantSchemaCovers(p.schema, this._permissionToCheck.values.schema)) {
                    // Field intersection not match => skip adding to relevant permissions
                    if (this._permissionToCheck.values.fields && p.fields && _.intersection(this._permissionToCheck.values.fields, p.fields).length <= 0) {
                        continue;
                    }

                    if (this._actionsMatch(p)) {
                        this._relevantPermissionsPerRole[index].push(p);
                        continue;
                    }

                    // An own grant meets the check as the filtered grant it stands for.
                    const ownGrant = this._ownGrant(p);
                    if (ownGrant) {
                        this._relevantPermissionsPerRole[index].push(ownGrant);
                    }
                }
            }

            // A fieldless grant on a more specific schema decides over an own grant on a broader
            // one, as the role editor shows it: `Content__crm: readOwn` next to
            // `Content__crm__notes: all` reads every note. Without this the own grant, read after
            // an entry holding `all`, would narrow it.
            const relevant = this._relevantPermissionsPerRole[index];
            this._relevantPermissionsPerRole[index] = relevant.filter((p) => !this._ownGrants.has(p) || !relevant.some((other) =>
                other.type === "allow" && !other.fields && !this._ownGrants.has(other) && other.schema.length > p.schema.length
            ));

            // Sort by schema length
            // Sort by fields length. 
            this._relevantPermissionsPerRole[index]
                .sort((a, b) => {
                    return b.schema.length - a.schema.length;
                })
                .sort((a, b) => {
                    if (a.fields && b.fields) {
                        return a.fields.length - b.fields.length;
                    }
                    return -1;
                })
                .sort((a, b) => {
                    return b.actions.includes("all") ? 1 : -1;
                });

            this._relevantPermissionsPerRole[index] = this._disallowsDecide(this._relevantPermissionsPerRole[index]);
        }

    }

    /**
     * Within one role a disallow beats an allow of the same schema, whichever the role lists first:
     * the last entry setting access decides (hasAccess, hasAccessStrict), so each plain disallow
     * (no record filter, no fields) moves behind the last plain allow of its schema. Entries of other
     * schemas, own grants and filtered or field entries keep their order.
     */
    private _disallowsDecide(relevant: Array<IPermission>): Array<IPermission> {
        const plain = (p: IPermission) => !p.filter && !p.fields && !this._ownGrants.has(p);
        const ordered = [...relevant];
        for (const disallow of relevant.filter((p) => p.type === "disallow" && plain(p))) {
            const from = ordered.indexOf(disallow);
            const lastAllow = _.findLastIndex(ordered, (p) => p.type === "allow" && plain(p) && p.schema === disallow.schema);
            if (lastAllow > from) {
                ordered.splice(from, 1);
                ordered.splice(lastAllow, 0, disallow);
            }
        }
        return ordered;
    }

    /**
     * Whether a role permission holds every action of the check, or `all`. A check normally names
     * one action, so this is almost an include; a check naming several needs all of them.
     */
    private _actionsMatch(p: IPermission): boolean {
        if (p.actions.includes("all")) {
            return true;
        }
        const checked = this._checkedActions;
        return _.intersection(checked, p.actions).length === checked.length;
    }

    /**
     * The filtered grant an own grant stands for, when an entry meets the check through its own
     * actions: an `allow` holding readOwn, updateOwn or deleteOwn acts as its base action (read,
     * update, delete) on the records whose owner field (see `ownerFieldOf`) names the subject, and
     * an own grant carrying a filter of its own needs both. From there the record filters judge it
     * like any filtered grant: hasAccessStrict a single record, getFilter a list.
     *
     * Undefined where an own action grants nothing: in a `disallow` (it denies nothing either),
     * when the entry's actions do not cover the check, on a check outside content, and on an entry
     * restricted to fields. Own actions are offered on content schemas only, never on fields: the
     * record filters only judge fieldless entries, so a field's own grant would reach every record,
     * and a write judges its fields on a payload that names no owner. Made for nobody an own grant
     * reaches no record, and it still decides where it stands, so a broader grant it narrows
     * (`Content: all` next to an own grant) never takes over.
     */
    private _ownGrant(p: IPermission): IPermission | undefined {
        if (p.type !== "allow" || p.fields || !p.actions.some(isOwnAction)) {
            return undefined;
        }
        const actions = _.uniq(p.actions.map((action) => isOwnAction(action) ? OWN_ACTIONS[action] : action));
        if (!this._checkedActions.every((action) => actions.includes(action))) {
            return undefined;
        }
        const ownerField = ownerFieldOf(this._permissionToCheck.values.schema);
        if (!ownerField) {
            return undefined;
        }
        if (!this._subject) {
            const unowned: IPermission = { ...p, actions, filter: JSON.stringify({ _hid: { $in: [] } }) };
            this._ownGrants.add(unowned);
            this._unowned.add(unowned);
            return unowned;
        }
        const owner = { [ownerField]: { $eq: this._subject.userHid } };
        const explicit = p.filter ? JSON.parse(p.filter) as Record<string, unknown> : {};
        // Side by side while the entry's own filter leaves the owner field alone, so the owner
        // condition stays a top-level key a store converts (Mongo keeps a user's `_hid` as `_id`).
        const ownGrant: IPermission = { ...p, actions, filter: JSON.stringify(allOf(explicit, owner)) };
        this._ownGrants.add(ownGrant);
        return ownGrant;
    }

    /**
     * A disallow's record filter reversed: the records it leaves. Each condition is negated on its
     * own, as the list filter has always read a filtered disallow (see getFilter).
     */
    private _reversed(filter: IFilter["fields"]): IFilter["fields"] {
        const reversed: IFilter["fields"] = {};
        for (const [key, value] of Object.entries(filter)) {
            reversed[key] = {"$not": value};
        }
        return reversed;
    }

    /**
     * The reversed record filters of a role's filtered disallows (see _reversed). They narrow an
     * allow's record filter that decides the role, wherever they stand in it: an own grant next to
     * `disallow read where state = secret` reads the user's records that are not secret, whichever
     * entry the role lists first.
     */
    private _deniedByFilters(relevantPermissions: IPermission[]): Array<IFilter["fields"]> {
        return relevantPermissions.flatMap((p) => p.type === "disallow" && p.filter && !p.fields
            ? [this._reversed(JSON.parse(p.filter) as IFilter["fields"])]
            : []);
    }

    /**
     * Whether a record passes a permission filter. The owner field is compared by its hid, whatever
     * shape it has here: a stored hid, a HerpId or a populated record (a list read populates
     * `createdBy` before it judges the record).
     */
    private _matches(filter: IFilter["fields"], content: IValues): boolean {
        const ownerField = ownerFieldOf(this._permissionToCheck.values.schema);
        const record = content && ownerField && content[ownerField] !== undefined
            ? { ...content, [ownerField]: hidOf(content[ownerField]) }
            : content;
        return new Query(filter).find([record]).count() === 1;
    }

    /**
     * Whether the roles may read a populated record of this checker's type: they may read the type
     * and, where reading it sets a condition on the record (a record filter, an own grant), the
     * record meets it. A populated record is a read of that record.
     */
    private _mayReadRecord(record: IValues): boolean {
        return this.hasAccess() === true && (this._fullAccess === true || this.hasAccessStrict(record));
    }


    /**
     * Tells access loose without checking filter permissions on a given content.
     * Use this to get fast information if the roles could have permission or not.
     * To get the real access info use *hasAccessStrict* with content
     */
    public hasAccess(): boolean {
        if (this._access !== undefined) {
            return this._access;
        }


        let fullAccessPerRole: boolean[] = [];
        let accessPerRole: boolean[] = [];

        for (const [roleIndex, relevantPermissions] of this._relevantPermissionsPerRole.entries()) {
            let accessInThisRole = false;
            let fullAccessInThisRole = true;
            let administrator = false;
            // Whether the role's access reaches the whole record (see getNotPermittedFieldPaths).
            let wholeRecord = false;
            // The record filter of the allow that decides the role's access, read as
            // hasAccessStrict reads the entries: the last one setting access decides, so a later
            // allow without a record filter or a fieldless disallow takes it back, while a
            // filtered disallow narrows it (see _deniedByFilters).
            let allowFilter: IFilter["fields"] | undefined;
            // Whether an allow's record filter decides so far, an own grant made for nobody too.
            let narrowed = false;

            for (const p of relevantPermissions) {
                // The administrator grant (only an allowed one is relevant, see _getRelevantPermissions)
                if (isAdministratorGrant(p)) {
                    accessInThisRole = true;
                    administrator = true;
                    continue;
                }

                // An own grant made for nobody reaches no record (see _ownGrant).
                if (this._unowned.has(p)) {
                    accessInThisRole = false;
                    wholeRecord = false;
                    allowFilter = undefined;
                    narrowed = true;
                    continue;
                }

                // Match the action
                if (p.type === "allow") {
                    accessInThisRole = true;
                    wholeRecord = !p.fields;
                    allowFilter = p.filter && !p.fields ? JSON.parse(p.filter) as IFilter["fields"] : undefined;
                    narrowed = allowFilter !== undefined;
                }
                if (p.type === "disallow") {
                    fullAccessInThisRole = false;

                    if (!p.filter && !p.fields) {
                        accessInThisRole = false;
                        wholeRecord = false;
                        allowFilter = undefined;
                        narrowed = false;
                    } else if (!narrowed) {
                        accessInThisRole = true;
                    }
                } 
            }

            // An administrator reads every record (hasAccessStrict), whatever else the role holds.
            if (administrator) {
                allowFilter = undefined;
                wholeRecord = true;
            }
            if (allowFilter) {
                fullAccessInThisRole = false;
                allowFilter = this._deniedByFilters(relevantPermissions).reduce<IFilter["fields"]>(
                    (narrowedFilter, denied) => allOf(narrowedFilter, denied) as IFilter["fields"],
                    allowFilter,
                );
            }
            this._accessPerRole[roleIndex] = accessInThisRole;
            this._wholeRecordPerRole[roleIndex] = accessInThisRole && wholeRecord;
            this._allowFilterPerRole[roleIndex] = accessInThisRole ? allowFilter : undefined;

            if (accessInThisRole) {
                accessPerRole.push(accessInThisRole);
                fullAccessPerRole.push(fullAccessInThisRole);
            } else {
                accessPerRole.push(false);
                fullAccessPerRole.push(false);
            }
        }

        if (fullAccessPerRole.find(hasAccess => hasAccess)) {
            this._fullAccess = true;
        }
        if (accessPerRole.find(hasAccess => hasAccess)) {
            this._access = true;
        }
        
        return this._access;
    }

    /**
     * Tells access strict based on a given content
     */
    public hasAccessStrict(content: IValues | BaseCollection) {
        const c = isOfType<BaseCollection>(content, "cloneValues") ? content.cloneValues() : content;

        let access = false;

        for (const relevantPermissions of this._relevantPermissionsPerRole) {
            // Whether an allow's record filter decides so far: the role's filtered disallows then
            // narrow it, wherever they stand, instead of replacing it (see _deniedByFilters).
            let narrowed = false;

            for (const p of relevantPermissions) {
                // The administrator grant (only an allowed one is relevant, see _getRelevantPermissions)
                if (isAdministratorGrant(p)) {
                    access = true;
                    return true;
                }

                // Match the action
                if (p.type === "allow") {
                    access = true;
                    narrowed = false;
                }
                if (p.type === "disallow" && !p.filter && !p.fields) {
                    access = false;
                    narrowed = false;
                }

                // Match the filter if set
                if (p.filter && !p.fields) {
                    const filter = JSON.parse(p.filter) as IFilter["fields"];
                    if (p.type === "allow") {
                        access = this._matches(filter, c);
                        narrowed = true;
                    } else if (!narrowed) {
                        // we have to reverse the disallow filter to get only allowed content back.
                        access = this._matches(this._reversed(filter), c);
                    }
                }
            }

            if (narrowed && access) {
                access = this._deniedByFilters(relevantPermissions).every((denied) => this._matches(denied, c));
            }

            // after each permission was considered. It could be that grant is set to false again.
            if (access) {
                // once granted by a role, other roles cannot deny anymore.
                return true;
            }     
        }

        return false;
    }


    /**
     * Gets all Path of content fields the user has no permission
     * @param permission 
     * @param roles 
     */
    public getNotPermittedFieldPaths(content: IValues | BaseCollection, args?: {populate: Populate}): FieldPath[] {
        const c = isOfType<BaseCollection>(content, "cloneValues") ? content.cloneValues() : content;
        let paths: FieldPath[] = [];

        // Add general disallow from schema when no permission. Roles add up (see hasAccess): a role
        // that denies the record as a whole has no say over the fields of a record another role
        // grants whole, as when the installation's User role denies creating users and the Admin
        // role creates one. A role granting some fields only does not lift that deny.
        this.hasAccess();
        const wholeRecordGranted = this._wholeRecordPerRole.some((wholeRecord) => wholeRecord);
        for (const [roleIndex, relevantPermissions] of this._relevantPermissionsPerRole.entries()) {
            if (wholeRecordGranted && !this._accessPerRole[roleIndex]) {
                continue;
            }
            for (const p of relevantPermissions.filter(per => !per.fields && !per.filter && per.type === "disallow")) {
                const loadedSchema = SchemaService.getInstance().getSchemaGeneric(this._permissionToCheck.values.schema);
                if (loadedSchema && paths.length === 0) {
                    eachFieldDeep(loadedSchema, (fieldPath) => {
                        paths = [...paths, fieldPath];
                    });
                }
            }
        }
        
        // Add disallows from permissions
        for (const relevantPermissions of this._relevantPermissionsPerRole) {
            for (const p of relevantPermissions) {
                if (!p.fields) {
                    continue;
                }

                const pathsToHandle = p.fields.map(field => field.split(".") as FieldPath);

                if (p.type === "disallow" && !p.filter) {
                    paths = [...paths, ...pathsToHandle];
                }

                if (p.type === "allow" && !p.filter) {
                    // remove the complete chain from disallowed paths
                    for (const pathToHandle of pathsToHandle) {
                        let pathsUpwards = [];
                        for (const per of pathToHandle) {
                            pathsUpwards.push(per);
                            paths = _.differenceWith(paths, [pathsUpwards],  _.isEqual);
                        }
                    }
                }

                if (p.filter) {
                    const filter = {fields: JSON.parse(p.filter)} as IFilter;
                    let filterAltered = filter?.fields ? filter.fields : {fields: {}};

                    const matches = this._matches(filterAltered, c);
                    if (matches && p.type === "disallow") {
                        paths = [...paths, ...pathsToHandle];
                    }

                    if (matches && p.type === "allow") {
                        for (const pathToHandle of pathsToHandle) {
                            let pathsUpwards = [];
                            for (const per of pathToHandle) {
                                pathsUpwards.push(per);
                                paths = _.differenceWith(paths, [pathsUpwards],  _.isEqual);
                            }
                        }
                    }
                }
            }
        }

        // Handle population
        const schema = SchemaService.getInstance().getSchemaGeneric(this._permissionToCheck.values.schema);
        if (schema) {
            const readers = new Map<string, PermissionChecker>();
            eachFieldDeep(schema, (fieldPath, fieldName, field, schemaPath) => {
                if (
                    isOfType<IFieldReference>(field, "reference") &&
                    field.fieldType === "reference" &&
                    _.has(c, fieldPath)
                ) {
                    // The injected system `tenant` reference is request context, not
                    // user-populated data: a role must NOT need read rights on the
                    // tenants entity to carry (or see) the tenant of its own content.
                    // Stripping it here silently dropped the tenant from creates and
                    // reads of every non-admin role (e.g. app users).
                    if (String(field._hid) === SystemConfigurationService.getInstance().getHid("field", "system", "tenant")) {
                        return;
                    }
                    // A bare hid is an address, not the referenced record's data: whoever may
                    // read the document it sits in may see it, and the gate on following it
                    // (read, execute, open) is checked where it is followed. So an order names
                    // its customer to a role without customer rights, the audit fields name
                    // the author a caller with the createdFields override set deliberately (an
                    // app writing in the asking user's name), and a menu names the workflow it
                    // triggers to a role holding `execute` but no `read` — that last case lost
                    // the hid and left the trigger button dead. A POPULATED reference is a read
                    // of the referenced record and still needs read rights on its type.
                    if (typeof _.get(c, fieldPath) !== "object") {
                        return;
                    }
                    // Populated content only needs read permission, on the populated record itself
                    // where reading its type sets a condition on the record (see _mayReadRecord).
                    const childChecker = this._readCheckerFor(field.reference.type, readers);
                    const childContent = _.get(c, fieldPath);
                    if (!childChecker?.hasAccess() || (isOfType<IValues>(childContent, "_hid") && !childChecker._mayReadRecord(childContent))) {
                        paths = [...paths, fieldPath];
                        return;
                    }

                    if (!isOfType<IValues>(childContent, "_hid")) {
                        // skip further processing if content is not an populated object
                        return;
                    }

                    const childForbiddenPaths = childChecker.getNotPermittedFieldPaths(childContent);
                    paths = [...paths, ...childForbiddenPaths.map(p => [...fieldPath, ...p])];
                }
                
                if (holdsReferenceItems(field) && _.has(c, fieldPath)) {
                    // References item by item (a list of references, or one referenceMultiple):
                    // bare hid strings until populated, objects once populated. Each populated
                    // item is judged by `_populatedItem`. Of an unreadable list item every key but
                    // its `_hid` is listed here, as callers omit these paths (the update payload
                    // included); applyPermissionOnContent shows the bare hid.
                    const childContent = _.get(c, fieldPath);
                    const isList = Array.isArray(childContent);
                    const items: Array<unknown> = isList ? childContent : [childContent];
                    items.forEach((item, itemIndex) => {
                        const populated = this._populatedItem(item, readers);
                        if (!populated) {
                            return;
                        }
                        const itemPath: FieldPath = isList ? [...fieldPath, String(itemIndex)] : fieldPath;
                        if (populated.readable) {
                            paths.push(...populated.reader.getNotPermittedFieldPaths(populated.record).map((p) => [...itemPath, ...p]));
                        } else if (isList) {
                            paths.push(...Object.keys(populated.record).filter((key) => key !== "_hid").map((key) => [...itemPath, key]));
                        } else {
                            paths.push(fieldPath);
                        }
                    });
                }
            });
        }

        // Credentials (fields flagged `sensitive`) never leave on a read, for administrators
        // neither: no role grants them. Populated documents nested in the content are judged by
        // their own type. Only reads: a create or update check must keep a new password in the
        // payload it filters.
        if (this._checkedActions.includes("read")) {
            paths = [...paths, ...sensitiveValuePaths(schema, c)];
        }

        // A nested path can be reached twice (a populated document's own check and the
        // sensitive walk); callers turn each path into an operation, so list it once. Keyed by
        // the joined path, so a long list of unreadable items stays linear.
        const unique = new Map<string, FieldPath>();
        for (const path of paths) {
            unique.set(path.join("\u0000"), path);
        }
        return [...unique.values()];
    }

    /**
     * The read checker for a type a reference names, built once per type and call, for the same
     * subject (an own grant on the referenced type reaches the subject's records). Undefined when
     * there is no type (a bare hid or an empty item).
     */
    private _readCheckerFor(type: string | undefined, readers: Map<string, PermissionChecker>): PermissionChecker | undefined {
        if (!type) {
            return undefined;
        }
        let reader = readers.get(type);
        if (!reader) {
            const permission = this._permissionToCheck.schema.build({...this._permissionToCheck.cloneValues(), schema: type, actions: ["read"]});
            reader = new PermissionChecker(permission, this._roles, this._subject);
            readers.set(type, reader);
        }
        return reader;
    }

    /**
     * A populated item of a reference with its read verdict, asked once: undefined for a bare hid
     * or an item without a type. A populated item is a read of the record it names, so it needs
     * read rights on the type its own `_hid` names — one list may mix types, and the type name,
     * never the raw hid, goes into Permission.schema. Of an unreadable item, a single reference
     * value (a reference, or one referenceMultiple) is omitted as a whole, as callers rely on the
     * missing field (MenuResolver hides a menu whose link it lost); an item of a list keeps its
     * `_hid`, an address and never a hole in the list.
     */
    private _populatedItem(item: unknown, readers: Map<string, PermissionChecker>): IPopulatedItem | undefined {
        if (!isOfType<IValues>(item, "_hid")) {
            return undefined;
        }
        const reader = this._readCheckerFor(typeOfPopulated(item), readers);
        return reader ? { record: item, reader, readable: reader._mayReadRecord(item) } : undefined;
    }

    /**
     * The content as it may be shown: every populated item of a list of references the roles may
     * not read becomes its bare hid — the address stays, the record does not, never a hole or
     * null. A single reference value is left to getNotPermittedFieldPaths, which omits it as a
     * whole (see `_populatedItem`). Readable populated items and references are walked with their
     * own type's checker, so an unreadable item deeper down collapses too. Copy-on-write: the
     * input is never mutated and comes back as is when nothing collapses.
     */
    private _collapseUnreadableReferences(content: IValues): IValues {
        const schema = SchemaService.getInstance().getSchemaGeneric(this._permissionToCheck.values.schema);
        if (!schema) {
            return content;
        }
        let shown = content;
        const readers = new Map<string, PermissionChecker>();
        eachFieldDeep(schema, (fieldPath, fieldName, field) => {
            const isMultiple = holdsReferenceItems(field);
            const isSingle = isOfType<IFieldReference>(field, "reference") && field.fieldType === "reference";
            if (!isMultiple && !isSingle) {
                return;
            }
            const value = _.get(shown, fieldPath);
            const showItem = (item: unknown, collapse: boolean): unknown => {
                const populated = this._populatedItem(item, readers);
                if (!populated) {
                    return item;
                }
                if (!populated.readable) {
                    return collapse ? String(populated.record._hid) : item;
                }
                return populated.reader._collapseUnreadableReferences(populated.record);
            };
            let next: unknown = value;
            if (isMultiple && Array.isArray(value)) {
                const items = value.map((item) => showItem(item, true));
                next = items.some((item, itemIndex) => item !== value[itemIndex]) ? items : value;
            } else if (value && typeof value === "object" && !Array.isArray(value)) {
                next = showItem(value, false);
            }
            if (next !== value) {
                shown = withValueAt(shown, fieldPath, next) as IValues;
            }
        });
        return shown;
    }

    
    /**
     * removes all fields without permission of a given content and returns the leftover values
     * @param content 
     * @returns 
     */
    public applyPermissionOnContent<T extends IValues, U extends BaseCollection>(content: T | U, args?: {populate: Populate}): Partial<T> {
        const c = typeof content.cloneValues === "function" ? content.cloneValues() : content;

        if (!this.hasAccessStrict(content)) {
            return {} as T;
        }

       const shown = this._collapseUnreadableReferences(c);
       const pathsToOmit = this.getNotPermittedFieldPaths(shown, args);
       // A fresh top level whatever is omitted: callers write `_label` and `_can` onto the result,
       // which must not reach a values object the caller passed in.
       return withoutPaths({ ...shown }, pathsToOmit) as Partial<T>;
    }

    /**
     * removes all fields without permission of a content list and returns the leftover values
     * @param contents 
     * @returns 
     */
    public applyPermissionOnContents<T extends IValues, U extends BaseCollection>(contents: Array<T | U>, args?: {populate: Populate}): Array<Partial<T>> {
        return contents.map(content => this.applyPermissionOnContent<T, U>(content, args));
    }


    /**
     * Returns a filter that can be used for database requests to only get allowed content.
     *
     * A role whose access an allow with a record filter decides (an own grant is one) reads exactly
     * what that filter matches; every other role with access reads what its filtered disallows
     * leave. The roles join as alternatives (`$or`), and a role without any condition leaves the
     * list unfiltered.
     */
    public getFilter(): IFilter {
        let filter: IFilter = {fields: {}};

        // when fullAccess is not set yet then run hasAccess to set fullAccess
        if (this._fullAccess === undefined) {
            this.hasAccess();
        }
        
        if (this._fullAccess) {
            return filter;
        }

        // A role narrowed by an allow's record filter joins below as a branch of its own.
        const narrowedByAllow = (roleIndex: number): boolean => this._allowFilterPerRole[roleIndex] !== undefined;

        // Count map to count filter appearance of each role
        let disallowFilter: {[key: string]: number} = {};

        // skip filter creation when a role has no permissions which means forbid everything.

        // create and count filter sets
        for (const [roleIndex, permissionsOfRole] of this._relevantPermissionsPerRole.entries()) {
            if (narrowedByAllow(roleIndex)) {
                continue;
            }
            let filterPerRole: IFilter[] = [];

            for (const p of permissionsOfRole) {
                let index = 0;
                filterPerRole[index] = {fields: {}};

                if (p.filter && !p.fields) {
                    const f = JSON.parse(p.filter) as IFilter["fields"];

                    if (p.type === "disallow") {
                        // we have to reverse the disallow filter to get only allowed content back.
                        for (const [fieldName, operators] of Object.entries(f)) {

                            for (const [operator, value] of Object.entries(operators)) {
                                if (Array.isArray(value)) {
                                    for (const [valIndex, val] of value.entries()) {
                                        const countKey = `${fieldName}.${operator}.${valIndex}.${val.toString()}`;
                                        if (disallowFilter[countKey]) {
                                            disallowFilter[countKey]++;
                                        } else {
                                            disallowFilter[countKey] = 1;
                                        }
                                    }
                                    continue; 
                                }

                                const countKey = `${fieldName}.${operator}.${value.toString()}`;
                                if (disallowFilter[countKey]) {
                                    disallowFilter[countKey]++;
                                } else {
                                    disallowFilter[countKey] = 1;
                                }
                            }
                        }
                    }
                }
                index++;
            }
        }

        // Go through every count and create a filter
        // only set the disallowFilter when the count is same as role length => this means, every role does forbid the filter
        const countedRoles = this._relevantPermissionsPerRole.filter((r, roleIndex) => r.length > 0 && !narrowedByAllow(roleIndex)).length;
        for (const [filterPath, count] of Object.entries(disallowFilter).filter(([, number]) => number === countedRoles)) {
            const [fieldName, operator, value, multipleValue] = filterPath.split(".");

            // extra dealing with multiple values to create a solid array
            if (multipleValue) {
                if (!_.has(filter.fields, [fieldName, "$not", operator])) {
                    _.set(filter.fields, [fieldName, "$not", operator], []);
                }
                filter.fields[fieldName]["$not"][operator].push(multipleValue);
                continue;
            }

            // all other values handle like this:
            _.set(filter.fields, [fieldName, "$not", operator], value);
        }

        const allowBranches = this._allowFilterPerRole.filter((fields): fields is IFilter["fields"] => fields !== undefined);
        if (allowBranches.length === 0) {
            return filter;
        }
        // The roles with access that no allow filter narrows read what the disallows above leave;
        // when that is everything, so is the list.
        const otherAccess = this._accessPerRole.some((access, roleIndex) => access && !narrowedByAllow(roleIndex));
        if (otherAccess && Object.keys(filter.fields).length === 0) {
            return {fields: {}};
        }
        const branches = otherAccess ? [...allowBranches, filter.fields] : allowBranches;
        const alternatives: Record<string, unknown> = {$or: branches};
        return {fields: branches.length === 1 ? branches[0] : alternatives as IFilter["fields"]};
    }


}