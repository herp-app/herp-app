import type User from "../system/user/User.js";
import type { IListResponse } from "herp-types";
import PermissionService from "../system/permissions/PermissionService.js";
import ContentService from "../system/content/ContentService.js";
import FilterService from "../system/filters/FilterService.js";
import HerpId from "../system/utils/idProvider/IdProvider.js";
import ValidationError from "../system/schemas/ValidationError.js";
import { ValidationMode } from "../system/schemas/ISchema.js";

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
    schema: `Content__${VOCABULARY_BUNDLE}__${VOCABULARY_ENTITY}`,
    actions: ["read"],
});

/** Renaming labels and deactivating terms — the curating half. */
const permissionManage = PermissionService.getInstance().createPermission({
    label: "Manage vocabularies",
    type: "allow",
    schema: "Vocabulary",
    actions: ["manage"],
});

interface IVocabularyTerm {
    label?: string;
    active?: boolean;
}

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
    if (!taken.includes(candidate)) return candidate;

    let index = 2;
    while (taken.includes(`${candidate}${index}`)) index++;
    return `${candidate}${index}`;
}

class VocabularyResolver {

    private static instance: VocabularyResolver;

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

        if (identifier.includes(".")) {
            try {
                return await contentService.getByHerpId(new HerpId(identifier));
            } catch {
                return undefined; // malformed or gone — treated as "no such vocabulary"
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

    /** Persists a new term map onto the vocabulary record. */
    private async _writeTerms(user: User, id: string, terms: Record<string, IVocabularyTerm>): Promise<void> {
        const contentService = ContentService.getInstance();
        const loaded = await contentService.getByNameAndId({
            bundle: VOCABULARY_BUNDLE,
            entity: VOCABULARY_ENTITY,
            id,
            validationOptions: { validationMode: ValidationMode.saveLoad },
        });

        const schema = contentService.getContentSchemaByName(VOCABULARY_BUNDLE, VOCABULARY_ENTITY);
        const contentToUpdate = await schema.buildPrepared({
            terms,
            updatedBy: user.values,
            updatedAt: new Date(),
        } as never, loaded.values);

        await contentService.update(id, contentToUpdate);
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

        const terms = (record.values.terms ?? {}) as Record<string, IVocabularyTerm>;

        const existing = Object.entries(terms).find(([, term]) =>
            String(term?.label ?? "").trim().toLowerCase() === trimmed.toLowerCase());
        if (existing) {
            return { key: existing[0], label: String(existing[1]?.label ?? trimmed) };
        }

        const key = toTermKey(trimmed, Object.keys(terms));

        // Written through the SYSTEM layer, not through ContentResolver: the
        // permission that governs this write is `Vocabulary:extend`, checked
        // above. Going through the content resolver would additionally demand
        // update rights on the vocabulary record itself — and granting those to
        // everyone who may add a colour would hand them the curating half
        // (renaming and retiring terms) as well, which is exactly the split
        // `extend` versus `manage` exists to prevent.
        await this._writeTerms(user, record._hid.toString(), { ...terms, [key]: { label: trimmed, active: true } });

        return { key, label: trimmed };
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

        return {
            hid: created._hid.toString(),
            name: trimmedName,
            label: String(created.values.label ?? trimmedName),
            terms: {},
        };
    }

    /**
     * Relabels or (de)activates a term. The key is never touched: records store
     * it, so it is the one part of a term that has to stay put.
     *
     * A term is never DELETED. Records holding it would be left pointing at
     * nothing, and no read path could tell that from a typo — deactivating
     * retires it from new input while keeping history legible.
     */
    public async updateTerm(args: { user: User, vocabulary: string, key: string, label?: string, active?: boolean }): Promise<{ key: string, label: string, active: boolean }> {
        const { user, vocabulary, key, label, active } = args;
        const roles = await user.getRoles();
        PermissionService.getInstance().checkPermissionStrict(permissionManage, roles, { vocabulary });

        const record = await this._find(vocabulary);
        if (!record) {
            throw new ValidationError({ path: ["vocabulary"], message: `The vocabulary "${vocabulary}" does not exist.` });
        }

        const terms = (record.values.terms ?? {}) as Record<string, IVocabularyTerm>;
        const term = terms[key];
        if (!term) {
            throw new ValidationError({ path: ["key"], message: `"${key}" is not a term of "${vocabulary}".` });
        }

        const trimmed = label === undefined ? undefined : String(label).trim();
        if (trimmed === "") {
            throw new ValidationError({ path: ["label"], message: "A term needs a label." });
        }

        const updated: IVocabularyTerm = {
            label: trimmed ?? term.label,
            active: active === undefined ? term.active !== false : active,
        };

        await this._writeTerms(user, record._hid.toString(), { ...terms, [key]: updated });

        return { key, label: String(updated.label ?? key), active: updated.active !== false };
    }

    /** Terms of one vocabulary, for pickers and the manager. */
    public async getTerms(args: { user: User, vocabulary: string }): Promise<{ vocabulary: string, terms: Record<string, IVocabularyTerm> }> {
        const roles = await args.user.getRoles();
        PermissionService.getInstance().checkPermissionStrict(permissionRead, roles, {});

        const record = await this._find(args.vocabulary);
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
