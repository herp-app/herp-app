import { jest } from '@jest/globals';
import Axios from 'axios';
import { IMAGE, packageImage } from '../../../../test/appsHarness.js';
import FakeContainerRuntime from '../../../../test/FakeContainerRuntime.js';
import AppError from '../AppError.js';
import { readFromEndpoint, readFromImage } from './installationSource.js';

/**
 * @file Specs of reading `userRolePermissions`: what an app wants every user to get on its content.
 * It is part of the payload the operator consents to, from an endpoint answer and from an image
 * alike, and it is carried only when the package asks for some, so the digest of every package
 * that does not ask stays what it was. A malformed entry is refused.
 */
describe('reading the permissions an app asks for the default user role', () => {
    const permission = { label: 'Products', type: 'allow', schema: 'Content__masterdata', actions: ['all'] };

    afterEach(() => {
        jest.restoreAllMocks();
    });

    const answering = (extra: Record<string, unknown>) => jest.spyOn(Axios, 'get')
        .mockResolvedValue({ data: { configurations: [], permissions: [], ...extra } });

    it('keeps them inside the payload of an endpoint answer', async () => {
        answering({ userRolePermissions: [permission] });

        expect((await readFromEndpoint('127.0.0.1', 6100)).data.userRolePermissions).toEqual([permission]);
    });

    it('refuses an endpoint answer with an entry that is no permission', async () => {
        answering({ userRolePermissions: [{ schema: 'Content__masterdata' }] });

        const refused = await readFromEndpoint('127.0.0.1', 6100).then(() => undefined, (error: unknown) => error);
        expect((refused as AppError).status).toBe('badData');
    });

    it('reads them from the manifest of an image, and carries nothing when it has none', async () => {
        const runtime = new FakeContainerRuntime();

        packageImage(runtime, { userRolePermissions: [permission] });
        expect((await readFromImage(runtime, IMAGE)).data.userRolePermissions).toEqual([permission]);

        packageImage(runtime, { userRolePermissions: [] });
        expect((await readFromImage(runtime, IMAGE)).data).not.toHaveProperty('userRolePermissions');

        packageImage(runtime);
        expect((await readFromImage(runtime, IMAGE)).data).not.toHaveProperty('userRolePermissions');
    });
});
