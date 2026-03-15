import { faker as Faker } from "@faker-js/faker";
import HerpId from "../src/system/utils/idProvider/IdProvider";
import ReferenceValue from "../src/system/fields/fields/ReferenceValue";
import { IUser } from "../src/system/user/User";
import { IRole } from "../src/system/user/Role";
import { IJob } from "../src/system/workflowsExecution/job/Job";
import { IContext } from "../src/system/contexts/Context";
import { IPermission } from "../src/system/permissions/Permission";
const ContentGenerator = {
    users: {
        user(permissions) {
            const role = new ReferenceValue("Content__system__roles.5e46457051e6aab371ec6667");
            role.setPopulatedDataRaw(ContentGenerator.users.role(permissions));
            return {
                _hid: new HerpId("Content__system__users").toString(),
                realName: Faker.person.firstName() + " " + Faker.person.lastName(),
                username: Faker.internet.username(),
                email: Faker.internet.email(),
                password: "$2a$08$VvBZAsxInbLN48fWVIvBh.Of0CGtqKaGTHcgICj.LAp01xpbN7NkO",
                language: "en",
                roles: [role],
                createdBy: "Content__system__users.60225da27a5b7d4bff0bf776",
                updatedBy: "Content__system__users.60225da27a5b7d4bff0bf776",
                createdAt: new Date(),
                updatedAt: new Date(),
            };
        },
        role(permissionsToSet) {
            const defaultPermissions = [
                {
                    label: "Admin",
                    type: "allow",
                    schema: "Special",
                    fields: ["admin"],
                    actions: ["all"]
                }
            ];
            const permissions = permissionsToSet ? permissionsToSet : defaultPermissions;
            return {
                _hid: new HerpId("Entity").toString(),
                title: "Admin",
                type: "custom",
                permissions,
                createdBy: "Content__system__users.60225da27a5b7d4bff0bf776",
                updatedBy: "Content__system__users.60225da27a5b7d4bff0bf776",
                createdAt: Faker.date.past(),
                updatedAt: Faker.date.past(),
            };
        },
        permission: (schema, actions, params) => {
            return {
                label: Faker.person.jobTitle(),
                type: "allow",
                schema,
                actions: actions ? actions : ["all"],
                ...params ? params : {},
            };
        }
    },
    workflows: {
        job: () => ({
            bundle: "workflow",
            jobData: "{}",
            logs: [],
            type: "job",
            priority: 1,
            progress: 0,
            status: "pending",
            triggerNodeTypeId: "nodeTypeMeta.60bd8989fbb09614608860b6",
            workflowId: new ReferenceValue(new HerpId("Workflow").toString()),
            createdBy: new ReferenceValue("Content__system__users.60225da27a5b7d4bff0bf776"),
            updatedBy: new ReferenceValue("Content__system__users.60225da27a5b7d4bff0bf776"),
            createdAt: new Date(),
            updatedAt: new Date(),
        })
    },
    contexts: {
        empty: () => ({
            _hid: new HerpId("Context").toString(),
            owner: new ReferenceValue("Content__system__users.60225da27a5b7d4bff0bf776"),
            data: {},
            createdAt: new Date(),
            updatedAt: new Date(),
            createdBy: new ReferenceValue("Content__system__users.60225da27a5b7d4bff0bf776"),
            updatedBy: new ReferenceValue("Content__system__users.60225da27a5b7d4bff0bf776"),
        })
    }
};
export default ContentGenerator;
//# sourceMappingURL=ContentGenerator.js.map