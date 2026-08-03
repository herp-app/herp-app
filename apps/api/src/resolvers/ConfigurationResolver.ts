import PermissionService from '../system/permissions/PermissionService.js';
import ConfigurationReloadService from '../system/configurations/ConfigurationReloadService.js';
import type User from '../system/user/User.js';

const permissionReload = PermissionService.getInstance().createPermission({
    label: 'Reload the configuration from disk',
    type: 'allow',
    schema: `Configuration`,
    actions: ['reload'],
});

/**
 * Bringing the running process back in line with the configuration files.
 *
 * The core reads the yml tree once, at boot. Everything that writes a config afterwards also updates
 * the registry it belongs to — the designers do it by hand, a service installation does it through
 * the migration path. What neither covers is a file changed from outside: an operator editing a yml,
 * restoring one from git, or pulling a branch. This is how that becomes visible without restarting
 * the process.
 */
class ConfigurationResolver {
    private static instance: ConfigurationResolver;

    private constructor() {
        PermissionService.getInstance().register(permissionReload);
    }

    public static getInstance(): ConfigurationResolver {
        if (!ConfigurationResolver.instance) {
            ConfigurationResolver.instance = new ConfigurationResolver();
        }

        return ConfigurationResolver.instance;
    }

    /**
     * Re-read every configuration file and rebuild the registries from it.
     *
     * Gated on its own permission rather than on any one config type: this touches all of them, and
     * being allowed to edit menus is not the same as being allowed to reload the whole system.
     */
    public async reload(user: User): Promise<{ reloaded: true }> {
        const roles = await user.getRoles();
        PermissionService.getInstance().checkPermission(permissionReload, roles);

        await ConfigurationReloadService.getInstance().reload();
        return { reloaded: true };
    }
}

export default ConfigurationResolver;
