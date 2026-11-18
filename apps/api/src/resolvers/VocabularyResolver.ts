import type User from "../system/user/User.js";
import type { IListResponse, IVocabularyTerm } from "herp-types";
import { contentTypeOf } from "herp-types";
import { isColorValue, toColorValue } from "herp-types/utils";
import PermissionService from "../system/permissions/PermissionService.js";
import { subjectOf } from "../system/permissions/PermissionChecker.js";
import ContentService from "../system/content/ContentService.js";
import { emitContentEvent } from "../system/eventLogs/emitContentEvent.js";
import FilterService from "../system/filters/FilterService.js";
import HerpId from "../system/utils/idProvider/IdProvider.js";
import ValidationError from "../system/schemas/ValidationError.js";
import { ValidationMode } from "../system/schemas/ISchema.js";
import { isVocabularyHid } from "../system/fields/fields/FieldVocabulary.js";

/**
 * @file The vocabulary resolver. It lists and creates vocabularies, reads their terms, adds terms
 * while data is entered and renames, colours or retires terms. Each step checks its own permission.
 */

const VOCABULARY_BUNDLE = "system";
const VOCABULARY_ENTITY = "vocabularies";

/**
 * Adding a term while entering data. Deliberately a permission of its own:
 * most people should be able to name a new colour without being allowed to
 * rename or retire the ones everybody else already uses.
 */
const permissionExtend = PermissionService.getInstance().createPermission({
    label: "Extend a vocabulary",
    type: "allow",
    schema: "Vocabulary",
    actions: ["extend"],
});

/**
 * Seeing a vocabulary at all. A vocabulary IS a content record, so its read gate
 * is the content permission — a `Vocabulary:read` of its own would be a second
 * gate for the same data, and the two could disagree.
 */
const permissionRead = PermissionService.getInstance().createPermission({
    label: "Read vocabularies",
    type: "allow",
    schema: contentTypeOf(VOCABULARY_BUNDLE, VOCABULARY_ENTITY),
    actions: ["read"],
});

/** Renaming labels, colouring and deactivating terms — the curating half. */
const permissionManage = PermissionService.getInstance().createPermission({
    label: "Manage vocabularies",
    type: "allow",
    schema: "Vocabulary",
    actions: ["manage"],
});

/**
 * A term as a write hands it to the schema. A `null` colour removes a stored
 * one: the update merges each term with its stored state, so a colour that is
 * just left out would stay.
 */
type ITermWrite = Omit<IVocabularyTerm, "color"> & { color?: string | null };

/** One vocabulary as the manager lists it. */
export interface IVocabularySummary {
    hid: string;
    name: string;
    label: string;
    terms: Record<string, IVocabularyTerm>;
}

/**
 * Turns a label into the stable key a record stores. Minted ONCE at creation;
 * the label stays editable afterwards, the key never changes — otherwise every
 * record holding it would silently point at nothing.
 */
export function toTermKey(label: string, taken: Array<string>): string {
    const base = String(label)
        .normalize("NFD").replace(/[̀-ͯ]/g, "")
        .replace(/ß/g, "ss")
        .replace(/[^A-Za-z0-9]+(.)?/g, (_all, next?: string) => (next ? next.toUpperCase() : ""))
        .replace(/^[0-9]+/, "");

    const candidate = base ? base[0].toLowerCase() + base.slice(1) : "term";
    if (!taken.includes(candidate)) { return candidate; }

    let index = 2;
    while (taken.includes(`${candidate}${index}`)) { index++; }
    return `${candidate}${index}`;
}

class VocabularyResolver {

    private static instance: VocabularyResolver;

    private constructor() {
        // `permissionRead` is the content permission of the vocabulary entity,
        // registered by ContentResolver like every other entity's.
        const permissionService = PermissionService.getInstance();
        permissionService.register(permissionExtend);
        permissionService.register(permissionManage);
    }

    public static getInstance(): VocabularyResolver {
        if (!VocabularyResolver.instance) {
            VocabularyResolver.instance = new VocabularyResolver();
        }
        return VocabularyResolver.instance;
    }

    /**
     * Resolves a vocabulary by either identifier.
     *
     * A field's `vocabulary` setting is a reference and therefore holds the
     * record's hid — but a plain name still resolves, because fields configured
     * before the setting became a reference carry one, and a hand-written yml
     * config is far more likely to name the list than to quote its hid.
     */
    private async _find(identifier: string) {
        const contentService = ContentService.getInstance();

        // Only the real hid shape addresses by hid — a merely dotted string is
        // a legacy or hand-written NAME and has to take the name lookup, or it
        // would silently resolve to nothing.
        if (isVocabularyHid(identifier)) {
            try {
                return await contentService.getByHerpId(new HerpId(identifier));
            } catch {
                return undefined; // gone — treated as "no such vocabulary"
            }
        }

        // A filter has to be BUILT from the entity's filter schema. A plain
        // object looks like it works but carries no `values`, so the adapter
        // reads an empty filter — silently returning everything on the find and
        // throwing on the count.
        const filter = FilterService.getInstance()
            .getFilterSchema(contentService.getContentSchemaByName(VOCABULARY_BUNDLE, VOCABULARY_ENTITY))
            .build({ fields: { name: { $eq: identifier } } });

        const found = await contentService.get(VOCABULARY_BUNDLE, VOCABULARY_ENTITY, {
            filter,
            limit: 1,
        });
        return found?.data?.[0];
    }

    /** Tail of the in-flight term-write chain, per vocabulary hid. */
    private readonly _termWrites = new Map<string, Promise<unknown>>();

    /**
     * Runs one read-modify-write of a vocabulary's terms — strictly one at a
     * time per record (the SharedDocumentInstance patch-queue pattern).
     *
     * The terms live in ONE map on the record, so two writes racing each other
     * would both read the same state and the later one would silently drop the
     * earlier one's term. Chaining makes every write re-read the record after
     * the previous one persisted: `change` receives the CURRENT terms, not the
     * ones the caller looked at before entering the queue. It may return
     * without a `terms` map to skip the write (the term existed already), and
     * whatever it throws reaches the caller unchanged.
     */
    private _changeTerms<T>(
        user: User,
        id: string,
        change: (current: Record<string, IVocabularyTerm>) => { terms?: Record<string, ITermWrite>, result: T },
    ): Promise<T> {
        const run = (this._termWrites.get(id) ?? Promise.resolve()).then(async () => {
            const contentService = ContentService.getInstance();
            const loaded = await contentService.getByNameAndId({
                bundle: VOCABULARY_BUNDLE,
                entity: VOCABULARY_ENTITY,
                id,
                validationOptions: { validationMode: ValidationMode.saveLoad },
            });

            const outcome = change((loaded.values.terms ?? {}) as Record<string, IVocabularyTerm>);
            if (!outcome.terms) { return outcome.result; }

            // Snapshot BEFORE anything of the write pipeline runs — `before`
            // must be the persisted state, not a view onto mutated values.
            const before = loaded.cloneValues();

            const schema = contentService.getContentSchemaByName(VOCABULARY_BUNDLE, VOCABULARY_ENTITY);
            const contentToUpdate = await schema.buildPrepared({
                terms: outcome.terms,
                updatedBy: user.values,
                updatedAt: new Date(),
            } as never, loaded.values);

            const updated = await contentService.update(id, contentToUpdate);

            // The write goes through ContentService (see addTerm on why), so
            // the content-change event ContentResolver would have emitted has
            // to be emitted here — Versions and the timeline consume it, and
            // `system__vocabularies` promises both apply to term changes.
            emitContentEvent({
                action: "update",
                bundle: VOCABULARY_BUNDLE,
                entity: VOCABULARY_ENTITY,
                hid: updated._hid.toString(),
                before,
                after: updated.cloneValues(),
                actor: user._hid.toString(),
            });

            return outcome.result;
        });

        // The stored link must survive a failing write — the caller still sees
        // the rejection — or every later write would be dropped with it.
        this._termWrites.set(id, run.catch(() => undefined));
        return run;
    }

    /**
     * Adds a term and returns its key. A dedicated call on purpose: a term must
     * never come into existence as a side effect of saving some other record —
     * a typo in a product form would otherwise enrich the shared list for
     * everyone, permanently.
     *
     * Idempotent by label: adding one that already exists returns the existing
     * key instead of creating a duplicate under a suffixed key.
     */
    public async addTerm(args: { user: User, vocabulary: string, label: string }): Promise<{ key: string, label: string }> {
        const { user, vocabulary, label } = args;
        const roles = await user.getRoles();
        PermissionService.getInstance().checkPermissionStrict(permissionExtend, roles, { vocabulary });

        const trimmed = String(label ?? "").trim();
        if (!trimmed) {
            throw new ValidationError({ path: ["label"], message: "A term needs a label." });
        }

        const record = await this._find(vocabulary);
        if (!record) {
            throw new ValidationError({ path: ["vocabulary"], message: `The vocabulary "${vocabulary}" does not exist.` });
        }

        // Written through the SYSTEM layer, not through ContentResolver: the
        // permission that governs this write is `Vocabulary:extend`, checked
        // above. Going through the content resolver would additionally demand
        // update rights on the vocabulary record itself — and granting those to
        // everyone who may add a colour would hand them the curating half
        // (renaming and retiring terms) as well, which is exactly the split
        // `extend` versus `manage` exists to prevent.
        //
        // The duplicate check runs INSIDE the serialized write: two concurrent
        // adds must see each other's term, both for the idempotency and for
        // the map they write back.
        return this._changeTerms(user, record._hid.toString(), (terms) => {
            const existing = Object.entries(terms).find(([, term]) =>
                String(term?.label ?? "").trim().toLowerCase() === trimmed.toLowerCase());
            if (existing) {
                // Returning the retired key would be a dead end: the field
                // rejects it on save, with no hint at what happened.
                if (existing[1]?.active === false) {
                    throw new ValidationError({
                        path: ["label"],
                        message: `"${String(existing[1]?.label ?? trimmed)}" was retired by a curator and is no longer offered. A vocabulary manager can reactivate it under Administration > Vocabularies.`,
                    });
                }
                return { result: { key: existing[0], label: String(existing[1]?.label ?? trimmed) } };
            }

            const key = toTermKey(trimmed, Object.keys(terms));
            return {
                terms: { ...terms, [key]: { label: trimmed, active: true } },
                result: { key, label: trimmed },
            };
        });
    }

    /**
     * All vocabularies, for the manager. Curating is an administrative job, so
     * the listing is gated on `manage` rather than on plain content read.
     */
    public async getVocabularies(user: User): Promise<IListResponse<IVocabularySummary>> {
        const roles = await user.getRoles();
        PermissionService.getInstance().checkPermissionStrict(permissionManage, roles, {});

        const found = await ContentService.getInstance().get(VOCABULARY_BUNDLE, VOCABULARY_ENTITY, {
            sort: { label: 1 },
            // Explicit, because the service otherwise caps at its default limit
            // and the manager would silently show a truncated list.
            limit: 500,
        });

        const data = (found?.data ?? []).map(record => ({
            hid: record._hid.toString(),
            name: String(record.values.name ?? ""),
            label: String(record.values.label ?? ""),
            terms: (record.values.terms ?? {}) as Record<string, IVocabularyTerm>,
        }));

        return { data, length: found?.length ?? data.length };
    }

    /**
     * Creates an empty vocabulary. The NAME is the contract fields reference,
     * so it is fixed at creation and never rewritten here — renaming it would
     * silently detach every field pointing at it.
     */
    public async createVocabulary(args: { user: User, name: string, label?: string }): Promise<IVocabularySummary> {
        const { user, name, label } = args;
        const roles = await user.getRoles();
        PermissionService.getInstance().checkPermissionStrict(permissionManage, roles, {});

        const trimmedName = String(name ?? "").trim();
        if (!trimmedName) {
            throw new ValidationError({ path: ["name"], message: "A vocabulary needs a name." });
        }
        // A dot is what separates a hid's type from its id, so a dotted name
        // could never be told apart from one — it would resolve to nothing.
        if (trimmedName.includes(".")) {
            throw new ValidationError({ path: ["name"], message: `A vocabulary name must not contain a dot ("${trimmedName}").` });
        }
        if (await this._find(trimmedName)) {
            throw new ValidationError({ path: ["name"], message: `A vocabulary named "${trimmedName}" already exists.` });
        }

        const contentService = ContentService.getInstance();
        const schema = contentService.getContentSchemaByName(VOCABULARY_BUNDLE, VOCABULARY_ENTITY);
        const now = new Date();
        const content = await schema.buildPrepared({
            name: trimmedName,
            label: String(label ?? "").trim() || trimmedName,
            terms: {},
            createdBy: user.values,
            updatedBy: user.values,
            createdAt: now,
            updatedAt: now,
        } as never);

        const created = await contentService.create(content);

        // Created through ContentService (gated on `manage` above), so the
        // content-change event ContentResolver would have emitted has to be
        // emitted here — Versions and the timeline consume it.
        emitContentEvent({
            action: "create",
            bundle: VOCABULARY_BUNDLE,
            entity: VOCABULARY_ENTITY,
            hid: created._hid.toString(),
            after: created.cloneValues(),
            actor: user._hid.toString(),
        });

        return {
            hid: created._hid.toString(),
            name: trimmedName,
            label: String(created.values.label ?? trimmedName),
            terms: {},
        };
    }

    /**
     * Relabels, colours or (de)activates a term. The key is never touched:
     * records store it, so it is the one part of a term that has to stay put.
     *
     * `color` left out keeps the colour, `null` or an empty string removes it,
     * anything else must be a colour a chip can show (see `isColorValue`). An
     * older MUI colour name is stored as its herp-ui colour.
     *
     * A term is never DELETED. Records holding it would be left pointing at
     * nothing, and no read path could tell that from a typo — deactivating
     * retires it from new input while keeping history legible.
     */
    public async updateTerm(args: { user: User, vocabulary: string, key: string, label?: string, active?: boolean, color?: string | null }): Promise<{ key: string, label: string, active: boolean, color?: string }> {
        const { user, vocabulary, key, label, active } = args;
        const color = toColorValue(args.color) as string | null | undefined;
        const roles = await user.getRoles();
        PermissionService.getInstance().checkPermissionStrict(permissionManage, roles, { vocabulary });

        const record = await this._find(vocabulary);
        if (!record) {
            throw new ValidationError({ path: ["vocabulary"], message: `The vocabulary "${vocabulary}" does not exist.` });
        }

        const trimmed = label === undefined ? undefined : String(label).trim();
        if (trimmed === "") {
            throw new ValidationError({ path: ["label"], message: "A term needs a label." });
        }

        const clearColor = color === null || color === "";
        if (color !== undefined && !clearColor && !isColorValue(color)) {
            throw new ValidationError({
                path: ["color"],
                message: `"${String(color)}" is not a color. Use #rrggbb, a herp colour like teal or grey, or info, success, warning or error.`,
            });
        }

        // Existence is checked INSIDE the serialized write, against the state
        // the previous write left behind — see _changeTerms.
        return this._changeTerms(user, record._hid.toString(), (terms) => {
            const term = terms[key];
            if (!term) {
                throw new ValidationError({ path: ["key"], message: `"${key}" is not a term of "${vocabulary}".` });
            }

            // A removed colour is written as null, so the stored term keeps no
            // colour key and looks exactly like one that never had a colour.
            const nextColor = clearColor ? undefined : (color ?? term.color);
            const updated: IVocabularyTerm = {
                label: trimmed ?? term.label,
                active: active === undefined ? term.active !== false : active,
                ...(nextColor ? { color: nextColor } : {}),
            };
            const written: ITermWrite = clearColor ? { ...updated, color: null } : updated;

            return {
                terms: { ...terms, [key]: written },
                result: {
                    key,
                    label: String(updated.label ?? key),
                    active: updated.active !== false,
                    ...(updated.color ? { color: updated.color } : {}),
                },
            };
        });
    }

    /** Terms of one vocabulary, for pickers and the manager. */
    public async getTerms(args: { user: User, vocabulary: string }): Promise<{ vocabulary: string, terms: Record<string, IVocabularyTerm> }> {
        const roles = await args.user.getRoles();
        const record = await this._find(args.vocabulary);
        // Judged on the vocabulary record itself, so a role's record filter or an own grant
        // (readOwn) on vocabularies reaches exactly the records it names.
        PermissionService.getInstance().checkPermissionStrict(permissionRead, roles, record ?? {}, subjectOf(args.user));

        return {
            vocabulary: args.vocabulary,
            terms: (record?.values?.terms ?? {}) as Record<string, IVocabularyTerm>,
        };
    }

    /** Whether the acting user may extend / curate — drives the input affordances. */
    public async getAbilities(user: User): Promise<{ extend: boolean, manage: boolean }> {
        const roles = await user.getRoles();
        const permissionService = PermissionService.getInstance();
        return {
            extend: permissionService.permission(permissionExtend, roles).hasAccess(),
            manage: permissionService.permission(permissionManage, roles).hasAccess(),
        };
    }
}

export default VocabularyResolver;
