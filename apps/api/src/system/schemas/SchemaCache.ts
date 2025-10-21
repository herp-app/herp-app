import SchemaBase from "./SchemaBase.js";

class SchemaCache {
    private _cache: Array<SchemaBase> = [];

    public getSchema(name: string): SchemaBase | undefined {
        const alreadyIn = this._cache.find(s => name === s.name);
        if (alreadyIn) {
            return alreadyIn;
        }
    }

    public setSchema(schema: SchemaBase) {
        const alreadyIn = this._cache.find(s => schema.name === s.name);
        if (alreadyIn) {
            return;
        }

        this._cache.push(schema);
    }
}

export default SchemaCache;