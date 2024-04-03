import SystemConfigurationService from "../configurations/SystemConfigurationService";
import Content from "../content/Content";
import ContentSchema from "../content/ContentSchema";
import { IValues } from "../fields/BaseCollection";
import ReferenceValue from "../fields/fields/ReferenceValue";
import Role, { IRole } from "./Role";
import UserService from "./UserService";


export interface IUser extends IValues {
    realName: string;
    username: string;
    email: string;
    password: string;
    language: string;
    roles: Array<ReferenceValue | IRole | string>;
    createdBy?: ReferenceValue | IRole | string;
    createdAt?: string | Date;
    updatedBy?: ReferenceValue | IRole | string;
    updatedAt?: string | Date;
}

const sysConf = SystemConfigurationService.getInstance();

// RealName
sysConf.setConfiguration({
    configuration: {
        _hid: "Field__string.613731682a4f572e33758d22",
        type: "field",
        bundle: "Bundle.60225c7f7b6d3248e45a5f00",
        name: "userRealName",
        fieldType: "string",
        label: "Name",
    },
    protectedFields: [],
});

// Username
sysConf.setConfiguration({
    configuration: {
        _hid: "Field__string.61372d863a3ab42bcec801a5",
        type: "field",
        bundle: "Bundle.60225c7f7b6d3248e45a5f00",
        name: "username",
        fieldType: "string",
        label: "Username",
    },
    protectedFields: [],
});

// E-Mail
sysConf.setConfiguration({
    configuration: {
        _hid: "Field__string.607440215a461512f98b1a3c",
        type: "field",
        bundle: "Bundle.60225c7f7b6d3248e45a5f00",
        name: "userEmail",
        fieldType: "string",
        label: "E-Mail",
    },
    protectedFields: [],
});

// Password
sysConf.setConfiguration({
    configuration: {
        _hid: "Field__password.60744519c1ee1614c73199e6",
        type: "field",
        bundle: "Bundle.60225c7f7b6d3248e45a5f00",
        name: "userPassword",
        fieldType: "password",
        label: "Password",
    },
    protectedFields: [],
});

// Roles
sysConf.setConfiguration({
    configuration: {
        _hid: "Field__multiple.607445fcb2cf1a15b3ca6daa",
        type: "field",
        bundle: "Bundle.60225c7f7b6d3248e45a5f00",
        name: "userRoles",
        fieldType: "multiple",
        label: "Roles",
        description: "Roles the user related to",
        items: {
            type: "field",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            name: "items",
            fieldType: "reference",
            label: "Role",
            description: "Role the user related to",
            reference: {
                type: "Content__system__roles"
            }
        },
    },
    protectedFields: [],
});

// Language
sysConf.setConfiguration({
    configuration: {
        _hid: "Field__enumeration.60744674d910fa1620a17eb7",
        type: "field",
        bundle: "Bundle.60225c7f7b6d3248e45a5f00",
        name: "userLanguage",
        fieldType: "enumeration", 
        label: "Language",
        defaultValue: "en",
        description: "The language of the user interface",
        items: {
            en: "English",
            de: "German",   
        }
    },
    protectedFields: [],
});

// Avatar base 64
sysConf.setConfiguration({
    configuration: {
        _hid: "Field__string.627a11e389e02ee60d83c5ef",
        type: "field",
        bundle: "Bundle.60225c7f7b6d3248e45a5f00",
        name: "userAvatar",
        fieldType: "string",
        label: "Avatar",
        optional: true,
    },
    protectedFields: [],
});

// User Entity
sysConf.setConfiguration({
    configuration: {
        _hid: "Entity.60225caf44a0b4492923d4f3",
        type: "entity",
        bundle: "Bundle.60225c7f7b6d3248e45a5f00",
        name: "users",
        label: "User",
        description: "Roles to manage access rights.",
        fields: {
            realName: sysConf.getHid("field", "system", "userRealName"),
            username: sysConf.getHid("field", "system", "username"),
            email: sysConf.getHid("field", "system", "userEmail"),
            password: sysConf.getHid("field", "system", "userPassword"),
            roles: sysConf.getHid("field", "system", "userRoles"),
            language: sysConf.getHid("field", "system", "userLanguage"),
            avatar: sysConf.getHid("field", "system", "userAvatar"),
        },
    },
    protectedFields: [
        "type",
        "bundle",
        "name",
    ]
});


/**
 * A Content that contains generic data and the schema
 *
 * @export
 * @class Content
 * @extends {BaseCollection}
 */
export default class User extends Content {

    public email: IUser["email"];
    public password: IUser["password"];
    public language: IUser["language"];
    public roles: Array<ReferenceValue>;

    private _roles: Array<Role> = [];

    constructor(values: IUser, schema: ContentSchema) {
        super({
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            entity: "users",
            values: values,
        }, schema);

        this.email = values.email;
        this.password = values.password;
        this.language = values.language;
        this.roles = values.roles.map(role => (role instanceof ReferenceValue) ? role : new ReferenceValue(role));
    }

    public async getRoles(): Promise<Array<Role>> {
        if (this._roles.length !== this.roles.length) {
            for (const roleId of this.roles) {
                const role = await roleId.getPopulatedData();
                this._roles.push(UserService.getInstance().getRoleByData(role.values));
            }
        }

        return this._roles;
    }

    getValuesSave(): IUser {
        return super.getValuesSave() as IUser;
    }

}