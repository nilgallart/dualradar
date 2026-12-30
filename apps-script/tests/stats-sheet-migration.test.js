// SPDX-License-Identifier: MPL-2.0
const fs = require('fs');
const vm = require('vm');
const assert = require('assert');

class FakeRange {
  constructor(sheet, row, col, nr=1, nc=1) { Object.assign(this,{sheet,row,col,nr,nc}); }
  getValues() {
    return Array.from({length:this.nr},(_,r)=>Array.from({length:this.nc},(_,c)=>this.sheet.grid[this.row-1+r]?.[this.col-1+c] ?? ''));
  }
  setValues(values) {
    values.forEach((line,r)=>line.forEach((v,c)=>{
      const rr=this.row-1+r, cc=this.col-1+c;
      while(this.sheet.grid.length<=rr) this.sheet.grid.push([]);
      while(this.sheet.grid[rr].length<=cc) this.sheet.grid[rr].push('');
      this.sheet.grid[rr][cc]=v;
    })); return this;
  }
  setValue(v) { return this.setValues([[v]]); }
  getValue() { return this.getValues()[0][0]; }
  clearContent() { for(let r=0;r<this.nr;r++) for(let c=0;c<this.nc;c++) if(this.sheet.grid[this.row-1+r]) this.sheet.grid[this.row-1+r][this.col-1+c]=''; return this; }
  setFontWeight(){return this;} setBackground(){return this;} setFontColor(){return this;} setNumberFormat(){return this;}
  setWrap(){return this;} setNote(){return this;} setFontSize(){return this;}
}
class FakeSheet {
  constructor(name, grid=[]) { this.name=name; this.grid=grid; this.charts=[]; this.hidden=[]; }
  getName(){return this.name;} setName(n){this.name=n;return this;}
  getLastRow(){let n=0;this.grid.forEach((row,i)=>{if(row.some(v=>v!==''&&v!==null&&v!==undefined))n=i+1;});return n;}
  getLastColumn(){let n=0;this.grid.forEach(row=>row.forEach((v,i)=>{if(v!==''&&v!==null&&v!==undefined)n=Math.max(n,i+1);}));return n;}
  getMaxColumns(){return 26;} getMaxRows(){return 1000;}
  getRange(a,b,c,d){
    if(typeof a==='string'){
      const m=a.match(/^([A-Z]+)(\d+)(?::([A-Z]+)(\d+))?$/); if(!m) throw Error('bad A1 '+a);
      const cv=x=>x.split('').reduce((n,ch)=>n*26+ch.charCodeAt(0)-64,0);
      const r=Number(m[2]), col=cv(m[1]), er=Number(m[4]||m[2]), ec=cv(m[3]||m[1]);
      return new FakeRange(this,r,col,er-r+1,ec-col+1);
    }
    return new FakeRange(this,a,b,c,d);
  }
  clear(){this.grid=[];return this;} hideColumns(a,b){this.hidden.push([a,b]);}
  insertColumnsAfter(){} setFrozenRows(){} autoResizeColumns(){} autoResizeRows(){}
  setColumnWidth(){} setColumnWidths(){}
  getCharts(){return this.charts.slice();} removeChart(c){this.charts=this.charts.filter(x=>x!==c);}
  newChart(){const chart={setChartType(){return this;},addRange(){return this;},setOption(){return this;},setPosition(){return this;},setHiddenDimensionStrategy(){return this;},build(){return this;}};return chart;}
  insertChart(c){this.charts.push(c);}
}
class FakeSpreadsheet {
  constructor(sheets){this.sheets=sheets;this.active=null;}
  getSheetByName(n){return this.sheets.find(s=>s.name===n)||null;}
  getSheets(){return this.sheets.slice();}
  insertSheet(n){const s=new FakeSheet(n);this.sheets.push(s);return s;}
  deleteSheet(s){this.sheets=this.sheets.filter(x=>x!==s);}
  setActiveSheet(s){this.active=s;}
  moveActiveSheet(pos){const i=this.sheets.indexOf(this.active);if(i<0)return;this.sheets.splice(i,1);this.sheets.splice(Math.max(0,pos-1),0,this.active);}
  getId(){return 'sheet-id';} getUrl(){return 'https://sheet.test';}
}

const legacyRows = [
  ['Timestamp','Edition','Date','Article publisher','Unique candidates','Selected stories','Share of selected stories'],
  [new Date('2026-11-17'),33,'2026-11-17','apnews.com',5,2,2/7],
  [new Date('2026-11-17'),33,'2026-11-17','ara.cat',4,1,1/7],
  [new Date('2026-11-18'),34,'2026-11-18','apnews.com',3,0,0],
  [new Date('2026-11-18'),34,'2026-11-18','bbc.co.uk',6,2,2/7]
];
const dashboard = new FakeSheet('Dashboard');
const oldChart1={getContainerInfo:()=>({getAnchorRow:()=>5})};
const oldChart2={getContainerInfo:()=>({getAnchorRow:()=>22})};
const oldChart3={getContainerInfo:()=>({getAnchorRow:()=>39})};
dashboard.charts=[oldChart1,oldChart2,oldChart3];
const source = new FakeSheet('Source Summary', legacyRows.map(r=>r.slice()));
const selected = new FakeSheet('Selected Stories', [['Timestamp','Edition','Date','Rank','RSS feed','Article publisher','Headline (EN)','Headline (CA)','Article URL'],['old',33,'2026-11-17',1,'feed','apnews.com','EN','CA','url']]);
const dailyHeader = ['Timestamp','Edition','Date','Feeds configured','Feeds measured','Feeds OK','Feeds with errors','Feed items advertised','Valid RSS articles pre-dedup','Unique candidates','Duplicates removed','Selected stories','Publishers represented','Top publisher share','Publisher concentration (HHI)'];
const daily33 = Array(15).fill(''); daily33[1]=33; daily33[2]='2026-11-17'; daily33[9]=9; daily33[11]=3;
const daily34 = Array(15).fill(''); daily34[1]=34; daily34[2]='2026-11-18'; daily34[9]=10; daily34[11]=2;
const daily = new FakeSheet('Daily Summary', [dailyHeader,daily33,daily34]);
const feed = new FakeSheet('Feed Performance', [['old feed']]);
const ss = new FakeSpreadsheet([dashboard,daily,feed,selected,source]);
const props = { getProperty:k=>k==='DUALRADAR_STATS_SPREADSHEET_ID'?'sheet-id':null, setProperty(){} };
const context = {
  PropertiesService:{getScriptProperties:()=>props},
  SpreadsheetApp:{openById:()=>ss,create:()=>ss},
  Logger:{log(){}},
  Charts:{ChartType:{LINE:'LINE'},ChartHiddenDimensionStrategy:{SHOW_BOTH:'SHOW_BOTH'}},
  DUALRADAR_STATS_SPREADSHEET_PROPERTY:'DUALRADAR_STATS_SPREADSHEET_ID',
  DUALRADAR_STATS_RECORDED_PROPERTY:'DUALRADAR_STATS_RECORDED_LATEST_V1'
};
vm.createContext(context);
vm.runInContext(fs.readFileSync(require('path').join(__dirname, '..', 'src', 'Estadistiques.gs'),'utf8'),context);
context.obtenirFullEstadistiquesDualRadar();

assert.deepStrictEqual(ss.getSheets().map(s=>s.name), ['Dashboard','Selected Stories','Source Summary']);
assert.strictEqual(selected.getLastRow(),2,'Selected Stories should remain untouched');
assert.strictEqual(dashboard.charts.length,3,'Dashboard should retain the two visible charts and recreate the historical line chart');
assert.deepStrictEqual(dashboard.getRange(1,18,1,4).getValues()[0], ['_Edition','_Date','_Unique candidates','_Selected stories']);
assert.deepStrictEqual(dashboard.getRange(2,18,2,4).getValues().map(r=>[r[0],r[2],r[3]]), [[33,9,3],[34,10,2]]);
assert.deepStrictEqual(source.getRange(1,1,1,6).getValues()[0], [
  'Information source','Total unique candidates','Unique candidates (latest edition)',
  'Total selected stories','Selected stories (latest edition)','Share of all selected stories'
]);
const visible=source.getRange(2,1,3,6).getValues();
const rows=Object.fromEntries(visible.map(row=>[row[0],row]));
assert.strictEqual(rows['apnews.com'][1],8);
assert.strictEqual(rows['apnews.com'][2],3);
assert.strictEqual(rows['apnews.com'][3],2);
assert.strictEqual(rows['apnews.com'][4],0);
assert.strictEqual(rows['ara.cat'][1],4);
assert.strictEqual(rows['ara.cat'][2],0);
assert.strictEqual(rows['ara.cat'][3],1);
assert.strictEqual(rows['bbc.co.uk'][1],6);
assert.strictEqual(rows['bbc.co.uk'][2],6);
assert.strictEqual(rows['bbc.co.uk'][3],2);
assert.strictEqual(rows['bbc.co.uk'][4],2);
assert.deepStrictEqual(source.hidden, [[8,7]]);
console.log('PASS existing Source Summary history migrates to lifetime roll-up');
console.log('PASS obsolete tabs removed; exactly three tabs remain');
console.log('PASS Selected Stories history preserved');
console.log('PASS Dashboard retains all three charts using hidden historical data');
console.log('PASS historical ledger stored in hidden columns H:N');
