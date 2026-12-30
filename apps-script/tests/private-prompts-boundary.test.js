// SPDX-License-Identifier: MPL-2.0
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..', '..');
const source = path.join(root, 'apps-script', 'src');
const read = (name) => fs.readFileSync(path.join(source, name), 'utf8');

const modules = {
  gemini: read('Gemini.gs'),
  keywords: read('Keywords.gs'),
  map: read('Mapa.gs'),
  history: read('Pindoles.gs')
};

// Public modules must delegate prompt construction to the separately maintained private file.
assert.match(modules.gemini, /construirPromptEditorialPrivat\(/);
assert.match(modules.gemini, /construirPromptReparacioBilinguePrivat\(problemesInicials, evidencies, data\)/);
assert.doesNotMatch(modules.gemini, /const\s+(?:repair)?prompt\s*=\s*`/i);
assert.match(modules.keywords, /construirPromptKeywordsPrivat\(/);
assert.doesNotMatch(modules.keywords, /const\s+prompt\s*=\s*`/i);
assert.match(modules.map, /construirPromptMapaPrivat\(/);
assert.doesNotMatch(modules.map, /const\s+prompt\s*=\s*`/i);
assert.doesNotMatch(modules.history, /function\s+construirInstruccionsControlHistoria\s*\(/);

const gitignore = fs.readFileSync(path.join(root, '.gitignore'), 'utf8');
assert.match(gitignore, /^apps-script\/src\/PromptsPrivats\.gs$/m);
const claspignore = fs.readFileSync(path.join(root, 'apps-script', '.claspignore'), 'utf8');
assert.match(claspignore, /^src\/PromptsPrivats\.gs$/m);
assert.match(claspignore, /^src\/Destinataris\.gs$/m);
assert.equal(fs.existsSync(path.join(source, 'PromptsPrivats.gs')), false,
  'Private prompt source must not be included in the public repository.');

const privateGuide = fs.readFileSync(path.join(root, 'apps-script', 'PRIVATE_PROMPTS.md'), 'utf8');
assert.match(privateGuide, /excluded from this public repository/i);
assert.match(privateGuide, /Edit the relevant prompt text directly inside `PromptsPrivats\.gs`/i);

console.log('PASS private prompt boundary: public modules delegate all prompt builders and private file is excluded from Git and clasp');
