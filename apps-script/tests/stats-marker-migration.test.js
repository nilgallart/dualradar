// SPDX-License-Identifier: MPL-2.0
'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const properties = {
  GEMINI_API_KEY: 'DO_NOT_CHANGE',
  DUALRADAR_RECENT_NEWS_HISTORY_V1: 'PRESERVE_HISTORY',
  DUALRADAR_STATS_RECORDED_20261117_58: '1',
  DUALRADAR_STATS_RECORDED_20261118_59: '1',
  DUALRADAR_STATS_RECORDED_20261125_59: '1',
  DUALRADAR_STATS_RECORDED_20261126_60: '1'
};
const scriptProperties = {
  getProperties: () => ({ ...properties }),
  getProperty: key => Object.prototype.hasOwnProperty.call(properties, key) ? properties[key] : null,
  setProperty: (key, value) => { properties[key] = String(value); return scriptProperties; },
  deleteProperty: key => { delete properties[key]; return scriptProperties; }
};
const context = {
  PropertiesService: { getScriptProperties: () => scriptProperties },
  Logger: { log: () => {} },
  LockService: { getScriptLock: () => ({ tryLock: () => true, releaseLock: () => {} }) }
};
vm.createContext(context);
for (const file of ['Config.gs', 'Estadistiques.gs']) {
  const sourcePath = path.join(__dirname, '..', 'src', file);
  vm.runInContext(fs.readFileSync(sourcePath, 'utf8'), context, { filename: file });
}

assert.equal(context.obtenirMarcadorEstadistiquesDualRadar('2026-11-26', 60), '20261126_60');
const migrated = context.compactarMarcadorsEstadistiquesDualRadar();
assert.equal(migrated.deleted, 4);
assert.deepEqual(JSON.parse(properties.DUALRADAR_STATS_RECORDED_LATEST_V1), {
  version: 1,
  ranges: [[58, 60]]
});
assert.equal(context.estadistiquesDualRadarJaRegistrades(scriptProperties, '2026-11-17', 58), true);
assert.equal(context.estadistiquesDualRadarJaRegistrades(scriptProperties, '2026-11-26', 60), true);
assert.equal(context.estadistiquesDualRadarJaRegistrades(scriptProperties, '2026-11-27', 61), false);
assert.equal(Object.keys(properties).filter(key => /^DUALRADAR_STATS_RECORDED_\d{8}_\d+$/.test(key)).length, 0);
assert.equal(properties.GEMINI_API_KEY, 'DO_NOT_CHANGE');
assert.equal(properties.DUALRADAR_RECENT_NEWS_HISTORY_V1, 'PRESERVE_HISTORY');
const secondRun = context.compactarMarcadorsEstadistiquesDualRadar();
assert.equal(secondRun.deleted, 0);
assert.deepEqual(JSON.parse(properties.DUALRADAR_STATS_RECORDED_LATEST_V1), {
  version: 1,
  ranges: [[58, 60]]
});

// Gaps are preserved and later merged only when the missing edition is recorded.
context.marcarEdicioRegistradaDualRadar(scriptProperties, 62);
assert.deepEqual(JSON.parse(properties.DUALRADAR_STATS_RECORDED_LATEST_V1), {
  version: 1,
  ranges: [[58, 60], [62, 62]]
});
context.marcarEdicioRegistradaDualRadar(scriptProperties, 61);
assert.deepEqual(JSON.parse(properties.DUALRADAR_STATS_RECORDED_LATEST_V1), {
  version: 1,
  ranges: [[58, 62]]
});
assert.equal(Object.keys(properties).filter(key => /^DUALRADAR_STATS_RECORDED_\d{8}_\d+$/.test(key)).length, 0);

console.log('PASS marker date/edition normalization');
console.log('PASS legacy per-edition markers compact into one Script Property');
console.log('PASS all legacy editions remain protected against duplicate processing');
console.log('PASS gaps remain unrecorded until the missing edition is completed');
console.log('PASS consecutive edition intervals merge; no per-edition keys are created');
console.log('PASS unrelated Script Properties remain unchanged');
console.log('PASS migration is safe to run more than once');
