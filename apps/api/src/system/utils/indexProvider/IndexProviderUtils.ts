import * as Fs from 'fs';
import * as Configs from "../../../serverconfig/index.js";
import * as Yaml from 'js-yaml';
import * as Path from "path";

const configurationDir: string = Path.join(import.meta.url, "/../../../../", Configs.getConfigurationManagement().path);

/* Loads a configuration file and converts from yaml to js object.
* @param file filename to load inside configurationDir
*/
/* istanbul ignore next */
export function  readYamlFile(file: string): any {
    const path = configurationDir + "/" + file;
    if (Fs.existsSync(path)) {
        return Yaml.loadAll(Fs.readFileSync(path, 'utf8'));
    }
   return null;
}

export function writeYamlFile(filename: string, content: any) {
    const path = filename.startsWith(configurationDir) ? filename : configurationDir + "/" + filename;
    const ymlFile = Yaml.dump(content);
    Fs.writeFileSync(path, ymlFile, { flag: 'w' });
}

