import {faker as Faker} from "@faker-js/faker";
import HerpId from "../src/system/utils/idProvider/IdProvider.js";
import Resolver from "../src/system/resolver/Resolver.js";
import ContentService from "../src/system/content/ContentService.js";
import type { IUser } from "../src/system/user/User.js";
import type { IRole } from "../src/system/user/Role.js";
import type { IContext } from "../src/system/contexts/Context.js";
import type { IPermission } from "../src/system/permissions/Permission.js";
const ContentGenerator = {
  users: {
      user(permissions?: Array<IPermission>): IUser {

        // Unique role hid per user: the Resolver cache is a shared singleton
        // and primeCache is first-write-wins, so a fixed hid would make every
        // user share whichever role was primed first (breaking restricted
        // permission tests). A fresh hid isolates each user's role.
        const roleHid = new HerpId("Content__system__roles").toString();
        // Prime the Resolver cache with the populated role so callers doing
        // `Resolver.resolve("BaseCollection", roleHid)` get the generated
        // role without hitting any app. Prime a *built* role instance:
        // primeCache then takes its direct-cache branch and skips the
        // dynamic `import()` in getSchema, which the jest ESM sandbox blocks.
        // Falls back to the raw object for setups without ContentService.
        try {
            const builtRole = ContentService.getInstance()
                .getContentSchemaByName("system", "roles")
                .build({ ...ContentGenerator.users.role(permissions), _hid: roleHid });
            void Resolver.primeCache(roleHid, builtRole).catch(() => {});
        } catch {
            void Resolver.primeCache(roleHid, ContentGenerator.users.role(permissions)).catch(() => {});
        }

        return {
            _hid: new HerpId("Content__system__users").toString(),
            realName: Faker.person.firstName() + " " + Faker.person.lastName(),
            username: Faker.internet.username(),
            email: Faker.internet.email(),
            password: "$2a$08$VvBZAsxInbLN48fWVIvBh.Of0CGtqKaGTHcgICj.LAp01xpbN7NkO",
            language: "en",
            roles: [roleHid] ,
            createdBy: "Content__system__users.60225da27a5b7d4bff0bf776",
            updatedBy: "Content__system__users.60225da27a5b7d4bff0bf776",
            createdAt: new Date(),
            updatedAt: new Date(),
        };
      },

      role(permissionsToSet?: Array<IPermission>): IRole {
          const defaultPermissions: Array<IPermission> = [
                {
                    label: "Admin",
                    type: "allow",
                    schema: "Special",
                    fields: ["admin"],
                    actions: ["all"]
                }
          ];
          const permissions: IRole["permissions"] = permissionsToSet ? permissionsToSet : defaultPermissions;
            return {
                _hid: new HerpId("Content__system__roles").toString(),
                title: "Admin",
                type: "custom",
                permissions,
                createdBy: "Content__system__users.60225da27a5b7d4bff0bf776",
                updatedBy: "Content__system__users.60225da27a5b7d4bff0bf776",
                createdAt: Faker.date.past(),
                updatedAt: Faker.date.past(),
            };
        },
        permission: (schema: IPermission["schema"], actions?: IPermission["actions"], params?: Partial<IPermission>): IPermission => {
            return {
                label: Faker.person.jobTitle(),
                type: "allow",
                schema,
                actions: actions ? actions : ["all"],
                ...params ? params : {},
            }
        }
  },
  contexts: {
    empty: (): IContext => ({
            _hid: new HerpId("Context").toString(),
           owner: "Content__system__users.60225da27a5b7d4bff0bf776" as IContext["owner"],
           data: {},
           createdAt: new Date(),
           updatedAt: new Date(),
           createdBy: "Content__system__users.60225da27a5b7d4bff0bf776" as IContext["createdBy"],
           updatedBy: "Content__system__users.60225da27a5b7d4bff0bf776" as IContext["updatedBy"],
    })
  }
};

export default ContentGenerator;
