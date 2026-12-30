// SPDX-License-Identifier: MPL-2.0
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const sourceDirectory = path.join(__dirname, '..', 'src');
const files = fs.readdirSync(sourceDirectory)
  .filter((file) => file.endsWith('.gs'))
  .sort();

if (files.length === 0) {
  throw new Error('No Apps Script modules were found in src/.');
}

// Apps Script modules share one global scope. Parsing them together catches
// cross-file syntax errors such as duplicate top-level lexical declarations.
const combinedSource = files.map((file) => {
  const contents = fs.readFileSync(path.join(sourceDirectory, file), 'utf8');
  return `// ---- ${file} ----\n${contents}`;
}).join('\n');

new vm.Script(combinedSource, { filename: 'dualradar-apps-script.js' });
console.log(`PASS combined Apps Script syntax (${files.length} modules)`);
