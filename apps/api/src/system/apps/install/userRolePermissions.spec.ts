import { jest } from '@jest/globals';
import UserService from '../../user/UserService.js';
import { grantUserRolePermissions, ownBundleNamesOf, userRolePermissionProblems } from './userRolePermissions.js';

/**
 * @file Specs of the permissions an app gives the default user role at its first install
 * (`userRolePermissions` of the manifest). An app may only open its own content: an `allow` on
 * `Content__<own bundle>` or one of its entities, nothing else. The grant adds what the role does
 * not have, is skipped when the operator said so in the wizard, and never fails the install.
 */

const OWN = 'Bundle.a00000000000000000000001';
const SECOND = 'Bundle.a00000000000000000000002';
const FOREIGN = 'Bundle.b00000000000000000000001';

const allow = (schema: string, extra: Record<string, unknown> = {}) => ({ label: 'x', type: 'allow' as const, schema, actions: ['all'], ...extra });

describe('userRolePermissions', () => {

    describe('the bundles an app may open to its users', () => {
        it('are the bundle of its manifest and the bundles it ships, by name', () => {
            const names = ownBundleNamesOf(OWN, [
                { type: 'bundle', _hid: SECOND, name: 'pricing' },
                { type: 'entity', _hid: 'Entity.a00000000000000000000003', bundle: FOREIGN, name: 'product' },
            ], [
                { _hid: OWN, name: 'ordermanagement' },
                { _hid: FOREIGN, name: 'masterdata' },
            ]);
            expect([...names].sort()).toEqual(['ordermanagement', 'pricing']);
        });
    });

    describe('what an app may ask for', () => {
        const own = new Set(['masterdata']);

        it('accepts an allow on its own content, the whole bundle or one entity', () => {
            expect(userRolePermissionProblems([allow('Content__masterdata'), allow('Content__masterdata__product', { actions: ['read'] })], own)).toEqual([]);
        });

        it('refuses content of another bundle, also one whose name only starts alike', () => {
            const problems = userRolePermissionProblems([allow('Content__system__users'), allow('Content__masterdataExtra')], own);
            expect(problems).toHaveLength(2);
            expect(problems[0]).toMatch(/Content__system__users.*own content/);
        });

        it('refuses everything that is no content: special rights, configuration types', () => {
            expect(userRolePermissionProblems([allow('Special', { fields: ['admin'] })], own)).toHaveLength(1);
            expect(userRolePermissionProblems([allow('Entity')], own)).toHaveLength(1);
        });

        it('refuses a disallow: an app gives its users access and takes none away', () => {
            const problems = userRolePermissionProblems([{ ...allow('Content__masterdata'), type: 'disallow' }], own);
            expect(problems).toHaveLength(1);
            expect(problems[0]).toMatch(/disallow/);
        });
    });

    describe('the grant', () => {
        const grant = jest.fn<UserService['grantDefaultUserRolePermissions']>();
        const lines: Array<string> = [];
        const log = (line: string): void => { lines.push(line); };

        beforeEach(() => {
            lines.length = 0;
            grant.mockReset();
            jest.spyOn(UserService, 'getInstance').mockReturnValue({ grantDefaultUserRolePermissions: grant } as unknown as UserService);
        });

        afterEach(() => {
            jest.restoreAllMocks();
        });

        it('adds the permissions to the default user role and says so', async () => {
            grant.mockResolvedValue('granted');
            await grantUserRolePermissions([allow('Content__masterdata')], {}, log);

            expect(grant).toHaveBeenCalledWith([allow('Content__masterdata')]);
            expect(lines.join(' ')).toMatch(/default user role/);
        });

        it('asks for nothing when the package has none', async () => {
            await grantUserRolePermissions(undefined, {}, log);
            expect(grant).not.toHaveBeenCalled();
        });

        it('is skipped when the operator switched it off in the wizard', async () => {
            await grantUserRolePermissions([allow('Content__masterdata')], { userRolePermissions: false }, log);

            expect(grant).not.toHaveBeenCalled();
            expect(lines.join(' ')).toMatch(/not granted/);
        });

        it('never fails the install: no role and an error are a line in the log', async () => {
            grant.mockResolvedValue('noRole');
            await expect(grantUserRolePermissions([allow('Content__masterdata')], {}, log)).resolves.toBeUndefined();
            expect(lines.join(' ')).toMatch(/no default user role/);

            grant.mockRejectedValue(new Error('connection lost'));
            await expect(grantUserRolePermissions([allow('Content__masterdata')], {}, log)).resolves.toBeUndefined();
            expect(lines.join(' ')).toMatch(/connection lost/);
        });
    });
});
