import type { IPersona } from "./Persona.js";
import type { IListResponse, IListSort } from "../utils/query/IQuery.js";
import PersonaSchema from "./PersonaSchema.js";
import Persona from "./Persona.js";
import ConfigurationService from "../configurations/ConfigurationService.js";
import SystemConfigurationService from "../configurations/SystemConfigurationService.js";
import { rebuildRegistry, setConfiguration } from "../configurations/ConfigurationUtils.js";
import MigrationService from "../migrations/MigrationService.js";
import BundleService from "../bundles/BundleService.js";
import Filter from "../filters/Filter.js";
import { buildQueryParameters } from "../utils/query/QueryUtils.js";
import { Query } from "mingo";


/**
 * Service singleton to work with personas
 *
 * @class PersonaService
 */
class PersonaService {
    private static instance: PersonaService;

    private personas: Array<Persona> = [];

    public static getInstance(): PersonaService {
        if (!PersonaService.instance) {
            PersonaService.instance = new PersonaService();
        }

        return PersonaService.instance;
    }

    /**
     * Rebuild the personas from the configuration files, without a restart.
     *
     * See {@link rebuildRegistry}: the registry is emptied first, because init() pushes the
     * system-seeded configurations unconditionally, and is restored if the rebuild fails.
     */
    public async reload(): Promise<void> {
        await rebuildRegistry([this.personas], () => this.init());
    }

    public async init() {
        // Load system personas
        const systemPersonas = SystemConfigurationService.getInstance().getConfigurationsByType("persona");
        for (const configuration of systemPersonas) {
            const schema = new PersonaSchema();
            schema.protectFields(configuration.protectedFields);
            try {
                let newPersona = schema.build(configuration.configuration as IPersona);
                this.personas.push(newPersona);
            } catch (e) {
                console.log("Error in persona", configuration.configuration, e);
            }
        }

        // Load personas from configurations
        const configurationService = ConfigurationService.getInstance();
        const configPersonas = await configurationService.getConfigurationsByType("persona");
        for (const configuration of configPersonas) {
            await setConfiguration<IPersona, PersonaSchema, Persona>(
                configuration as IPersona,
                new PersonaSchema(),
                this.personas,
                persona => persona.name === (configuration as IPersona).name && persona.bundle.toString() === (configuration as IPersona).bundle.toString(),
            );
        }
    }


    /**
     * Creates a new persona
     *
     * @param {IPersona} personaConfiguration
     * @return {*}  {Promise<Persona>}
     * @memberof PersonaService
     */
    /**
     * Resolves a bundle HID to the bundle's name for migration operations.
     */
    private _getBundleName(bundleHid: string): string {
        const bundle = BundleService.getInstance().getBundleById(bundleHid);
        if (!bundle) throw new Error(`Bundle "${bundleHid}" not found`);
        return bundle.name;
    }


    public async createPersona(personaConfiguration: IPersona): Promise<Persona> {
        const schema = new PersonaSchema();
        const newPersona = schema.build(personaConfiguration);

        const existingPersonaArrayIndex = this.personas.findIndex(persona => persona.name === personaConfiguration.name && persona.bundle.toString() === personaConfiguration.bundle.toString()); // name property has to be unique

        if (existingPersonaArrayIndex < 0) {
            this.personas.push(newPersona);
            const values = newPersona.values;
            const bundleName = this._getBundleName(values.bundle.toString());
            await MigrationService.getInstance().createAndApplyMigration(
                bundleName,
                'menu-designer',
                `Create persona ${values.name}`,
                [{ action: 'ensurePersona', params: {
                    _hid: values._hid.toString(),
                    name: values.name,
                    bundle: bundleName,
                    bundleHid: values.bundle.toString(),
                    label: values.label,
                    icon: values.icon,
                    color: values.color,
                    primaryMenu: values.primaryMenu?.toString(),
                    weight: values.weight,
                }}],
            );
            return newPersona;
        } else {
            throw new Error(`The Persona ${newPersona.name} can not be created. The persona already exists.`);
        }
    }


    /**
     * Updates an existing persona
     *
     * @param {IPersona} personaConfiguration
     * @return {*}  {Promise<Persona>}
     * @memberof PersonaService
     */
    public async updatePersona(id: string, personaConfiguration: IPersona): Promise<Persona> {

        const existingPersonaArrayIndex = this.personas.findIndex(persona => persona._hid.toString() === id); // name property has to be unique

        if (existingPersonaArrayIndex >= 0) {
            this.personas[existingPersonaArrayIndex] = this.personas[existingPersonaArrayIndex].schema.build(personaConfiguration, this.personas[existingPersonaArrayIndex].values);
            const values = this.personas[existingPersonaArrayIndex].values;
            const bundleName = this._getBundleName(values.bundle.toString());
            await MigrationService.getInstance().createAndApplyMigration(
                bundleName,
                'menu-designer',
                `Update persona ${values.name}`,
                [{ action: 'ensurePersona', params: {
                    _hid: values._hid.toString(),
                    name: values.name,
                    bundle: bundleName,
                    bundleHid: values.bundle.toString(),
                    label: values.label,
                    icon: values.icon,
                    color: values.color,
                    primaryMenu: values.primaryMenu?.toString(),
                    weight: values.weight,
                }}],
            );
            return this.personas[existingPersonaArrayIndex];
        } else {
            throw new Error(`The Persona ${personaConfiguration.name} with the id ${id} does not exist.`);
        }
    }



    /**
     * Returns a personas with a specific id
     *
     * @return {*}  {Array<Persona>}
     * @memberof PersonaService
     */
    getPersonaById(id: string): Persona {
        return this.personas.find(persona => persona._hid.toString() === id);
    }


    /**
     * Deletes a persona by id
     *
     * @param {string} id
     * @return {*}  {Promise<void>}
     * @memberof PersonaService
     */
    public async deletePersona(id: string): Promise<void> {
        const existingPersonaArrayIndex = this.personas.findIndex(persona => persona._hid.toString() === id);

        if (existingPersonaArrayIndex >= 0) {
            const persona = this.personas[existingPersonaArrayIndex];
            const values = persona.values;
            const bundleName = this._getBundleName(values.bundle.toString());
            await MigrationService.getInstance().createAndApplyMigration(
                bundleName,
                'menu-designer',
                `Delete persona ${values.name}`,
                [{ action: 'removePersona', params: { name: values.name, bundle: bundleName, bundleHid: values.bundle.toString() } }],
            );
            this.personas.splice(existingPersonaArrayIndex, 1);
        } else {
            throw new Error(`The Persona with the id ${id} does not exist.`);
        }
    }



    /**
     * Returns all available personas
     *
     * @return {*}  {Array<Persona>}
     * @memberof PersonaService
     */
    getPersonas(args?: { limit?: number; skip?: number;  sort?: IListSort; filter?: Filter; }): IListResponse<Persona> {
        if (args) {        
            const queryParams = buildQueryParameters({
                limit: args.limit,
                skip: args.skip,
                sort: args.sort,
                filter: args.filter,
            });
            const filter = queryParams.filter instanceof Filter ? queryParams.filter.cloneValues() : {fields: {}, _hid: ""};
            let query = new Query(filter.fields);
            let cursor = query.find(this.personas);
            const count = query.find(this.personas).count();

            const list = cursor.all() as Array<Persona>;

            return {
                data: list,
                length: count,
            };
        }

        return {
            data: this.personas,
            length: this.personas.length,
        };
    }
}

// Singleton export
export default PersonaService;