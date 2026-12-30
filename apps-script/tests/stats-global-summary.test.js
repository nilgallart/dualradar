// SPDX-License-Identifier: MPL-2.0
const fs = require('fs');
const vm = require('vm');
const assert = require('assert');

const file = require('path').join(__dirname, '..', 'src', 'Estadistiques.gs');
const code = fs.readFileSync(file, 'utf8');

const start = code.indexOf('  // Historial per edició guardat en columnes ocultes H:N');
const end = code.indexOf('  function obtenirMarcadorEstadistiquesDualRadar', start);
assert(start >= 0 && end > start, 'No s’han trobat les funcions d’agregació');
const safeStart = code.indexOf('  function dualRadarSafeSheetText');
const safeEnd = code.indexOf('  // Historial per edició guardat en columnes ocultes H:N', safeStart);
const executable = code.slice(safeStart, safeEnd) + code.slice(start, end);

const context = {};
vm.createContext(context);
vm.runInContext(executable, context);

const history = [
  [new Date('2026-01-01'), 1, '20260101', 'apnews.com', 8, 2, 0.4],
  [new Date('2026-01-01'), 1, '20260101', 'ara.cat', 5, 1, 0.2],
  [new Date('2026-01-01'), 1, '20260101', 'bbc.co.uk', 2, 0, 0],
  [new Date('2026-01-02'), 2, '20260102', 'apnews.com', 3, 1, 0.25],
  [new Date('2026-01-02'), 2, '20260102', 'bbc.co.uk', 4, 2, 0.5]
];
const result = context.construirAgregatFontsDualRadar(history);
const byName = Object.fromEntries(result.rows.map(row => [row[0], row]));
assert.strictEqual(result.latestEdition, 2);
assert.deepStrictEqual(Array.from(byName['apnews.com'].slice(1)), [11, 3, 3, 1, 0.5]);
assert.deepStrictEqual(Array.from(byName['ara.cat'].slice(1)), [5, 0, 1, 0, 1 / 6]);
assert.deepStrictEqual(Array.from(byName['bbc.co.uk'].slice(1)), [6, 4, 2, 2, 2 / 6]);

// Una edició sense fonts manté els totals històrics però posa a zero els valors de l’última edició.
const withEmptyLatest = history.concat([
  [new Date('2026-01-03'), 3, '20260103', '__NO_SOURCE__', 0, 0, 0]
]);
const emptyResult = context.construirAgregatFontsDualRadar(withEmptyLatest);
assert.strictEqual(emptyResult.latestEdition, 3);
assert(emptyResult.rows.every(row => row[2] === 0 && row[4] === 0));

// Mock mínim de rang i full per provar que reprocessar una edició substitueix, no duplica.
class Range {
  constructor(sheet, row, col, numRows=1, numCols=1) {
    this.sheet=sheet; this.row=row; this.col=col; this.numRows=numRows; this.numCols=numCols;
  }
  getValues() {
    const out=[];
    for(let r=0;r<this.numRows;r++) {
      const line=[];
      for(let c=0;c<this.numCols;c++) line.push(this.sheet.grid[this.row-1+r]?.[this.col-1+c] ?? '');
      out.push(line);
    }
    return out;
  }
  setValues(values) {
    values.forEach((line,r)=>line.forEach((value,c)=>{
      const rr=this.row-1+r, cc=this.col-1+c;
      while(this.sheet.grid.length<=rr) this.sheet.grid.push([]);
      while(this.sheet.grid[rr].length<=cc) this.sheet.grid[rr].push('');
      this.sheet.grid[rr][cc]=value;
    }));
    return this;
  }
  clearContent() {
    for(let r=0;r<this.numRows;r++) for(let c=0;c<this.numCols;c++) {
      const rr=this.row-1+r, cc=this.col-1+c;
      if(this.sheet.grid[rr]) this.sheet.grid[rr][cc]='';
    }
    return this;
  }
  setNumberFormat(){return this;} setWrap(){return this;} setNote(){return this;}
}
class Sheet {
  constructor(){this.grid=[];}
  getLastRow(){let n=0; this.grid.forEach((row,i)=>{if(row.some(v=>v!==''&&v!==null&&v!==undefined)) n=i+1;}); return n;}
  getRange(r,c,nr,nc){return new Range(this,r,c,nr,nc);}
  hideColumns(){}
  setColumnWidth(){} setColumnWidths(){} autoResizeRows(){}
}
const sheet = new Sheet();
sheet.getRange(1,8,1,7).setValues([['_Timestamp','_Edition','_Date','_Article publisher','_Unique candidates','_Selected stories','_Edition share']]);
sheet.getRange(2,8,history.length,7).setValues(history);
context.actualitzarResumGlobalFontsDualRadar(sheet, 3, '20260103', [
  [new Date('2026-01-03'), 3, '20260103', 'apnews.com', 10, 2, 0.4],
  [new Date('2026-01-03'), 3, '20260103', 'ara.cat', 7, 3, 0.6]
]);
let once = sheet.getRange(2,1,3,6).getValues();
const totalCandidatesOnce = once.reduce((sum,row)=>sum+(Number(row[1])||0),0);
const totalSelectedOnce = once.reduce((sum,row)=>sum+(Number(row[3])||0),0);
assert.strictEqual(totalCandidatesOnce, 39);
assert.strictEqual(totalSelectedOnce, 11);
context.actualitzarResumGlobalFontsDualRadar(sheet, 3, '20260103', [
  [new Date('2026-01-03'), 3, '20260103', 'apnews.com', 10, 2, 0.4],
  [new Date('2026-01-03'), 3, '20260103', 'ara.cat', 7, 3, 0.6]
]);
const twice = sheet.getRange(2,1,3,6).getValues();
assert.strictEqual(JSON.stringify(twice), JSON.stringify(once), 'La repetició de la mateixa edició no ha de duplicar totals');

console.log('PASS syntax');
console.log('PASS aggregate totals across editions');
console.log('PASS latest edition values, including zero-source edition');
console.log('PASS same-edition reprocessing is idempotent');
