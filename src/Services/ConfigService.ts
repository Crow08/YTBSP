import Configuration from "../Model/Configuration";
import persistenceService from "./PersistenceService";

class ConfigService {
    private configuration: Configuration;
    private onChangeCallbackList: ((config: Configuration, changedKeys?: Set<string>) => void)[] = [];

    constructor() {
        this.configuration = new Configuration();
    }

    getConfig(): Configuration {
        return this.configuration;
    }

    setConfig(newConfiguration: Configuration) {
        if (!newConfiguration.equals(this.configuration)) {
            const changedKeys = this.diffConfig(this.configuration, newConfiguration);
            this.configuration = newConfiguration;
            // Hydrated from persistence: notify listeners without writing back to localStorage.
            this.onConfigUpdated(changedKeys, false);
        }
    }

    addChangeListener(callback: (config: Configuration, changedKeys?: Set<string>) => void): void {
        this.onChangeCallbackList.push(callback);
    }

    updateConfig(info: any): void {
        const oldConfig = Object.assign(new Configuration(), this.configuration);
        this.configuration.updateConfiguration(info);
        if (!this.configuration.equals(oldConfig)) {
            const changedKeys = this.diffConfig(oldConfig, this.configuration);
            this.onConfigUpdated(changedKeys, true);
        }
    }

    private diffConfig(oldConfig: Configuration, newConfig: Configuration): Set<string> {
        const changed = new Set<string>();
        for (const key of Object.keys(newConfig)) {
            if (oldConfig[key] !== newConfig[key]) {
                changed.add(key);
            }
        }
        return changed;
    }

    private onConfigUpdated(changedKeys: Set<string>, persist: boolean) {
        this.onChangeCallbackList.forEach(callback => {
            callback(this.configuration, changedKeys);
        });
        if (persist) {
            persistenceService.saveConfig(this.configuration);
        }
    }
}

const configService = new ConfigService();
export default configService;
