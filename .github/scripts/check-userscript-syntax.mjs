import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Script } from 'node:vm';

// Userscript managers run these files as classic scripts. Oxlint also accepts module syntax in .js files.
const files = readdirSync('userscripts', { recursive: true, withFileTypes: true })
  .filter((entry) => entry.isFile() && entry.name.endsWith('.js'))
  .map((entry) => join(entry.parentPath, entry.name))
  .sort();

for (const filename of files) {
  try {
    new Script(readFileSync(filename, 'utf8'), { filename });
  } catch (error) {
    console.error(error.stack);
    process.exitCode = 1;
  }
}
