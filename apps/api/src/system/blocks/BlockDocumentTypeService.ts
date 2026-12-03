import { Query } from "mingo";
import { appBlocksIssues, documentTypesOf } from "herp-blocks";
import type { IAppBlocks } from "herp-blocks";
import type { IListFilter, IListResponse, IListSort } from "../utils/query/IQuery.js";
import type App from "../apps/model/App.js";
import type BlockDocumentType from "./BlockDocumentType.js";
import { buildQueryParameters } from "../utils/query/QueryUtils.js";
import { consoleError } from "../utils/helper.js";
import AppService from "../apps/AppService.js";
import BlockDocumentTypeSchema from "./BlockDocumentTypeSchema.js";

/**
 * @file The document type registry of the block system: which kinds of block documents the
 * installed apps render, and with which blocks.
 *
 * An app declares its document types in its code and sends them with its registration (herp-blocks'
 * `appBlocksOf`). The core keeps them on the app record, like the endpoints. This service holds
 * nothing of its own: it reads the records of the installed apps and builds one BlockDocumentType
 * per document type, with the block descriptors put back in. So there is nothing to reload when an
 * app registers again, is installed or is removed. The built records are kept per block
 * registration and built again only when an app record carries a new one.
 *
 * Only installed apps are read: the registration of an app that is not installed takes no login.
 */
class BlockDocumentTypeService {
    private static instance: BlockDocumentTypeService;

    /** The records built from one block registration, by the registration object of the app record. */
    private readonly _built = new WeakMap<IAppBlocks, Array<BlockDocumentType>>();
    /** What was already reported, so a read does not say it again. */
    private readonly _reported = new Set<string>();
    private _schema: BlockDocumentTypeSchema | undefined;

    public static getInstance(): BlockDocumentTypeService {
        if (!BlockDocumentTypeService.instance) {
            BlockDocumentTypeService.instance = new BlockDocumentTypeService();
        }

        return BlockDocumentTypeService.instance;
    }

    /** The document types of the installed apps. Filter, sort, skip and limit work as in every list. */
    public getDocumentTypes(args?: {
        limit?: number;
        skip?: number;
        sort?: IListSort;
        filter?: IListFilter;
    }): IListResponse<BlockDocumentType> {
        const all = this._all();
        if (!args) {
            return { data: all, length: all.length };
        }
        const queryParams = buildQueryParameters({ limit: args.limit, skip: args.skip, sort: args.sort, filter: args.filter });
        const query = new Query(queryParams.filter);
        const length = query.find(all).count();
        const data = query.find<BlockDocumentType>(all)
            .sort(queryParams.sort)
            .skip(queryParams.skip)
            .limit(queryParams.limit)
            .all();
        return { data, length };
    }

    /** The document type with this hid, or undefined. */
    public getDocumentTypeById(hid: string): BlockDocumentType | undefined {
        return this._all().find((documentType) => documentType._hid.toString() === String(hid));
    }

    /** The document type with this name (`<app name>/<name>`), or undefined. A field names it this way. */
    public getDocumentTypeByName(name: string): BlockDocumentType | undefined {
        return this._all().find((documentType) => documentType.name === name);
    }

    private _all(): Array<BlockDocumentType> {
        const all: Array<BlockDocumentType> = [];
        const byHid = new Map<string, BlockDocumentType>();
        for (const app of AppService.getInstance().getApps().data) {
            if (app.values.installed !== true) { continue; }
            for (const documentType of this._ofApp(app)) {
                const hid = documentType._hid.toString();
                const first = byHid.get(hid);
                if (first) {
                    this._report(`${hid}:${documentType.name}`, `Document type ${documentType.name} is ignored: its hid ${hid} already belongs to ${first.name}`);
                    continue;
                }
                byHid.set(hid, documentType);
                all.push(documentType);
            }
        }
        return all;
    }

    /** The document types of one app record, built once per block registration it carries. */
    private _ofApp(app: App): Array<BlockDocumentType> {
        const blocks = app.values.blocks;
        if (blocks === undefined || blocks === null || typeof blocks !== "object") { return []; }
        const known = this._built.get(blocks);
        if (known) { return known; }

        const built: Array<BlockDocumentType> = [];
        // A record file can be edited by hand, so what the registration checked is checked again.
        const issues = appBlocksIssues(blocks, app.name);
        if (issues.length > 0) {
            this._report(`${app.name}:${issues[0]}`, `The block registration of the app ${app.name} is ignored: ${issues.slice(0, 5).join("; ")}`);
        } else {
            this._schema ??= new BlockDocumentTypeSchema();
            for (const entry of documentTypesOf(blocks)) {
                try {
                    built.push(this._schema.build({
                        _hid: entry._hid,
                        type: "blockDocumentType",
                        bundle: String(app.values.bundle ?? ""),
                        name: entry.name,
                        label: entry.label,
                        ...(entry.description !== undefined ? { description: entry.description } : {}),
                        app: app._hid.toString(),
                        capabilities: [...entry.capabilities],
                        blocks: Object.fromEntries(Object.entries(entry.blocks).flatMap(([type, block]) => (block ? [[type, block]] : []))),
                    }));
                } catch (error) {
                    this._report(`${app.name}:${entry.name}`, `Document type ${entry.name} is ignored: ${error instanceof Error ? error.message : String(error)}`);
                }
            }
        }
        this._built.set(blocks, built);
        return built;
    }

    private _report(key: string, message: string): void {
        if (this._reported.has(key)) { return; }
        this._reported.add(key);
        consoleError(message);
    }
}

export default BlockDocumentTypeService;
