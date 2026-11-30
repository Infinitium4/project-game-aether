import Ajv from "ajv";
import { readFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";

const schema = JSON.parse(await readFile(new URL("../../contracts/asset.schema.json", import.meta.url), "utf8"));
export const validate = new Ajv({allErrors: true, strictRequired: false, strictTypes: false}).compile(schema);

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const paths = process.argv.slice(2);
  if (!paths.length) {
    console.error("Usage: node tools/dev/validate-assets.mjs <manifest.json> [...]");
    process.exitCode = 1;
  }
  for (const path of paths) {
    try {
      const manifest = JSON.parse(await readFile(path, "utf8"));
      if (!validate(manifest)) throw new Error(JSON.stringify(validate.errors));
      console.log(path + " OK");
    } catch (error) {
      console.error(path, error.message);
      process.exitCode = 1;
    }
  }
}
