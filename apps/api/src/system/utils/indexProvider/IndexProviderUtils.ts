import * as Fs from 'fs';
import * as Configs from "../../../serverconfig/index.js";
import * as Yaml from 'js-yaml';
import * as Path from "path";
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname  = Path.dirname(__filename);

const configurationDir: string = Path.join(__dirname, "/../../../../", Configs.getConfigurationManagement().path);

/* Loads a configuration file and converts from yaml to js object.
* @param file filename to load inside configurationDir
*/
/* istanbul ignore next */
export function  readYamlFile(file: string): any {
    const path = configurationDir + "/" + file;
    if (Fs.existsSync(path)) {
        const ymlContent = Yaml.loadAll(Fs.readFileSync(path, 'utf8'));
        return ymlContent;
    }
   return null;
}

export function writeYamlFile(filename: string, content: any) {
    const path = filename.startsWith(configurationDir) ? filename : configurationDir + "/" + filename;
    const ymlFile = Yaml.dump(content);
    Fs.writeFileSync(path, ymlFile, { flag: 'w' });
}

