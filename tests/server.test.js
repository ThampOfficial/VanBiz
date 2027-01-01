// Server tests for apps-script/Code.gs, run with:  node tests/server.test.js
// Code.gs runs inside a Node vm with in-memory stand-ins for the Apps Script services.
// All data here is made up (the repo is public).
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert');
const crypto = require('crypto');

// Apps Script loads every .gs file of the project into one global scope: Code.gs + Bot.gs (Tama Bot)
const BOT_FILE = process.env.BOT_PATH || path.join(__dirname, '..', 'apps-script', 'Bot.gs');
const CODE = fs.readFileSync(process.env.CODE_PATH || path.join(__dirname, '..', 'apps-script', 'Code.gs'), 'utf8') +
  (fs.existsSync(BOT_FILE) ? '\n' + fs.readFileSync(BOT_FILE, 'utf8') : '');

// ---------- Apps Script stand-ins ----------
class Range {
  constructor(sheet, r, c, nr, nc) {
    if (c + nc - 1 > sheet.maxCols) throw new Error('The coordinates of the range are outside the dimensions of the sheet.');
    Object.assign(this, { sheet, r, c, nr, nc });
  }
  getValues() {
    this.sheet.reads = (this.sheet.reads || 0) + 1;
    const out = [];
    for (let i = 0; i < this.nr; i++) {
      const row = this.sheet.rows[this.r - 1 + i] || [];
      const vals = [];
      for (let j = 0; j < this.nc; j++) { const v = row[this.c - 1 + j]; vals.push(v === undefined || v === null ? '' : v); }
      out.push(vals);
    }
    return out;
  }
  getValue() { return this.getValues()[0][0]; }
  setValues(v) {
    for (let i = 0; i < this.nr; i++) {
      const idx = this.r - 1 + i;
      this.sheet.rows[idx] = this.sheet.rows[idx] || [];
      for (let j = 0; j < this.nc; j++) this.sheet.rows[idx][this.c - 1 + j] = v[i][j];
    }
  }
  setValue(v) { this.setValues([[v]]); }
  setNumberFormat(f) { this.sheet.formats.push({ r: this.r, c: this.c, nr: this.nr, nc: this.nc, f }); return this; }
  clearContent() { this.setValues(Array.from({ length: this.nr }, () => Array(this.nc).fill(''))); }
}

class Sheet {
  constructor(name, rows, maxCols) {
    this.name = name;
    this.rows = rows.map(r => r.slice());
    this.maxCols = maxCols || Math.max(26, ...this.rows.map(r => r.length));
    this.formats = [];
  }
  getLastRow() {
    for (let i = this.rows.length - 1; i >= 0; i--) {
      if ((this.rows[i] || []).some(v => v !== '' && v !== null && v !== undefined)) return i + 1;
    }
    return 0;
  }
  getRange(r, c, nr, nc) { return new Range(this, r, c, nr || 1, nc || 1); }
  appendRow(a) { this.rows.length = this.getLastRow(); this.rows.push(a.slice()); }
  deleteRow(r) { this.rows.splice(r - 1, 1); }
  getMaxColumns() { return this.maxCols; }
  insertColumnsAfter(after, n) { this.maxCols += n; }
}

function fixtureSheets() {
  const careHeader = ['LogID', 'AnimalID', 'Address / unit', 'Visit date(s)', 'Time of the day', 'Wet food', 'Brand/flavour/amount/location:',
    'PlacementPhoto', 'Dry food', 'Water (location + refill)', 'Treat', 'Avoid food?', 'FoodTrashBin', 'Litter (location)', 'PlacementPhoto',
    'LitterTrashBin', 'Cleaning Supply', 'Medication (Name/dose/time/how to give)', 'Vet / Emergency', 'Key Return', 'Door / Balcony / Window',
    'Hiding place', 'Special Instruction', 'Notes', 'Water', 'Medication'];
  return {
    'Animals Lover': new Sheet('Animals Lover', [
      ['ProductID', 'Animal Name', 'Category', 'Picture', 'Owner', 'Location', 'Room number', 'Note'],
      ['aaaa1111', 'Mochi', 'Cat', 'Animals Lover_Images/aaaa1111.Picture.1.jpg', 'Ann', '100 Fake St', '304', 'Buzz 1111 lockbox 0000'],
      ['bbbb2222', 'Tofu', '', '', 'Ben', '', '12 Test Ave', ''],
      ['cccc3333', 'Kumo', 'Cat', '', 'Cid', '7 Sample Rd', '', 'Gate code 4321']
    ]),
    PetCareLog: new Sheet('PetCareLog', [
      careHeader,
      ['log00001', 'aaaa1111', '100 Fake St. Buzz 2222. Room 304', '', 'Morning', true, '1 pouch',
        'PetCareLog_Images/log00001.PlacementPhoto.1.jpg', '', 'Sink', '', '', 'Under sink', 'Closet',
        'PetCareLog_Images/log00001.PlacementPhoto.2.jpg', 'Genie', '', '', '', 'Lockbox 1234', 'Keep balcony closed', 'Under bed', 'No counter', 'note']
    ], 31),
    Jobs: new Sheet('Jobs', [
      ['JobID', 'AnimalID', 'ServiceType', 'Sessions', 'Date From', 'Date To', 'Price', 'Tip', 'Pick up Price', 'Cost', 'Source', 'Note'],
      ['job00001', 'aaaa1111', 'Boarding', 12, '2026-02-26', '2026-03-09', 138, 25.88, '', '', 'Rover', ''],
      ['job00002', 'bbbb2222', 'Dropin Visit', 3, '2026-04-04', '2026-04-06', 37.8, '', '', '', '', '']
    ]),
    AnimalPhotos: new Sheet('AnimalPhotos', [
      ['PhotoID', 'AnimalID', 'Photo'],
      ['ph000001', 'aaaa1111', 'AnimalPhotos_Images/ph000001.Photo.1.jpg']
    ]),
    Products: new Sheet('Products', [
      ['ProductID', 'ProductName', 'Picture', 'Buy Date', 'Buy Price', 'Post Date', 'Post Price', 'Sale Date', 'Sale Price', 'Note'],
      ['prod0001', 'Tent', 'Products_Images/prod0001.Picture.1.jpg', '2025-12-03', 0, '2025-12-08', 70, '2026-01-05', 40, 'note']
    ]),
    Poker: new Sheet('Poker', [['Date', 'Session ID', 'Player', 'Buyin', 'Chips Cashed Out', 'Loss / Gain', 'Payout (CAD)']]),
    Poker_HouseRake: new Sheet('Poker_HouseRake', [['Date', 'SessionID', 'HouseRakeChips', 'Notes']])
  };
}

function load(opts) {
  opts = opts || {};
  const sheets = opts.sheets || fixtureSheets();
  const stats = { openById: 0, scans: {}, trashed: [] };
  const folders = {};
  let fileSeq = 0;

  const cacheStore = {};
  const VALUE_LIMIT = 100 * 1024; // assumption: CacheService limits each value to 100KB of UTF-8 bytes
  const checkSize = v => { if (Buffer.byteLength(String(v), 'utf8') > VALUE_LIMIT) throw new Error('Argument too large: value'); };
  const cache = {
    get: k => (k in cacheStore ? cacheStore[k] : null),
    getAll: ks => { const o = {}; ks.forEach(k => { if (k in cacheStore) o[k] = cacheStore[k]; }); return o; },
    put: (k, v) => { checkSize(v); cacheStore[k] = String(v); },
    putAll: m => { Object.keys(m).forEach(k => checkSize(m[k])); Object.keys(m).forEach(k => { cacheStore[k] = String(m[k]); }); },
    remove: k => { delete cacheStore[k]; },
    removeAll: ks => ks.forEach(k => { delete cacheStore[k]; })
  };

  const props = Object.assign({}, opts.props || {});
  const net = { calls: [], handler: opts.fetch || null };   // UrlFetchApp: tests answer as LINE / Gemini
  const html = { calls: [] };
  const htmlOut = { setTitle() { return this; }, addMetaTag() { return this; }, setXFrameOptionsMode() { return this; } };

  const makeCtx = () => {
  const ctx = {
    console: { log() {}, warn() {}, error() {} },
    Logger: { log() {} },
    Session: { getScriptTimeZone: () => 'America/Vancouver' },
    SpreadsheetApp: {
      openById: () => {
        stats.openById++;
        return {
          getSheetByName: n => sheets[n] || null,
          insertSheet: n => (sheets[n] = new Sheet(n, [])),
          getSpreadsheetTimeZone: () => 'America/Vancouver'
        };
      },
      flush() {}
    },
    LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) },
    CacheService: { getScriptCache: () => cache },
    PropertiesService: { getScriptProperties: () => ({ getProperty: k => (k in props ? props[k] : null), setProperty: (k, v) => { props[k] = v; }, deleteProperty: k => { delete props[k]; } }) },
    Utilities: {
      formatDate: (d, tz, fmt) => fmt === 'HH:mm'
        ? String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0')
        : d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'),
      getUuid: () => crypto.randomUUID(),
      base64Decode: s => s,
      base64Encode: s => s,
      newBlob: (bytes, mime, name) => ({ name }),
      sleep: ms => { stats.slept = (stats.slept || 0) + ms; }
    },
    ScriptApp: { getOAuthToken: () => 'oauth-token' },
    DriveApp: {
      Access: { ANYONE_WITH_LINK: 1 }, Permission: { VIEW: 1 },
      getFileById: id => ({ setTrashed: v => { if (v) stats.trashed.push(id); }, setName: n => { stats.renamed = (stats.renamed || []).concat([[id, n]]); } }),
      getFolderById: id => {
        const files = folders[id] || (folders[id] = []);
        return {
          getFiles() {
            stats.scans[id] = (stats.scans[id] || 0) + 1;
            let i = 0;
            return { hasNext: () => i < files.length, next: () => { const f = files[i++]; return { getName: () => f.name, getId: () => f.id, getSize: () => f.size || 0, getMimeType: () => f.mime || 'image/jpeg', isTrashed: () => stats.trashed.indexOf(f.id) >= 0 }; } };
          },
          getFolders() { return { hasNext: () => false }; },
          createFile(blob) {
            const f = { name: blob.name, id: 'NEWFILE' + (++fileSeq) + '_xxxxxxxxxxxxxxxxxxxxxx', size: blob.getBytes ? blob.getBytes().length : 0 };
            files.push(f);
            return { getName: () => f.name, getId: () => f.id, setSharing() {} };
          }
        };
      }
    },
    UrlFetchApp: {
      fetch: (url, o) => {
        net.calls.push({ url: url, opts: o || {} });
        if (!net.handler) throw new Error('no network in tests');
        return net.handler(url, o || {});
      }
    },
    HtmlService: {
      XFrameOptionsMode: { ALLOWALL: 1 },
      createHtmlOutputFromFile: f => { html.calls.push(f); return htmlOut; },
      createHtmlOutput: s => { html.calls.push(s); return htmlOut; }
    },
    ContentService: {
      MimeType: { JSON: 'json', TEXT: 'text' },
      createTextOutput: t => ({ content: t, mime: null, setMimeType(m) { this.mime = m; return this; }, getContent() { return this.content; } })
    }
  };
  vm.createContext(ctx);
  vm.runInContext(CODE + '\n;globalThis.__t = { CONFIG: CONFIG };', ctx);
  return ctx;
  };

  const w = { ctx: makeCtx(), sheets, stats, folders, props, html, cacheStore, net };
  // Apps Script starts every request with empty memory; only CacheService, sheets and Drive carry over.
  w.next = () => { w.ctx = makeCtx(); return w.ctx; };
  const C = w.ctx.__t.CONFIG;
  folders[C.ANIMALS_LOVER_FOLDER_ID] = [{ name: 'aaaa1111.Picture.1.jpg', id: 'COVERAAAA1111_xxxxxxxxxxxx' }];
  folders[C.ANIMAL_PHOTOS_FOLDER_ID] = [{ name: 'ph000001.Photo.1.jpg', id: 'PHOTO0000001_xxxxxxxxxxxxx' }];
  folders[C.PRODUCTS_FOLDER_ID] = [{ name: 'prod0001.Picture.1.jpg', id: 'PRODUCT00001_xxxxxxxxxxxxx' }];
  folders[C.CARE_PHOTOS_FOLDER_ID] = [
    { name: 'log00001.PlacementPhoto.1.jpg', id: 'CAREFOOD0001_xxxxxxxxxxxxx' },
    { name: 'log00001.PlacementPhoto.2.jpg', id: 'CARELITTER01_xxxxxxxxxxxxx' }
  ];
  return w;
}

const row = (w, sheet, id, col) => w.sheets[sheet].rows.find(r => String(r[(col || 1) - 1]) === id);
const pet = (w, id, force) => w.ctx.getPetSitterData(force).find(p => p.id === id);
const plain = v => JSON.parse(JSON.stringify(v));
const api = (w, action, args) => JSON.parse(w.ctx.doPost({ postData: { contents: JSON.stringify({ action, args, key: 'k' }) } }).getContent());
const ymd = d => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
const dayOffset = n => { const d = new Date(); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() + n); return ymd(d); };
const mochiEdit = extra => Object.assign({
  id: 'aaaa1111', name: 'Mochi', category: 'Cat', owner: 'Ann', location: '100 Fake St', room: '304',
  careDetail: { timeOfDay: 'Morning', wetFood: 'true', wetFoodBrand: '1 pouch', water: 'Sink', keyReturn: 'Lockbox 1234' }
}, extra || {});

// ---------- tests ----------
const tests = [];
const test = (name, fn) => tests.push({ name, fn });

// Security
test('doGet does not serve the HtmlService app (it would let anyone call server functions without the API key)', () => {
  const w = load();
  const out = w.ctx.doGet({});
  assert.strictEqual(w.html.calls.length, 0, 'HtmlService page was served');
  assert.strictEqual(typeof out.getContent, 'function', 'expected a ContentService text response');
});

test('rotateApiKey replaces the key: the old key is refused, the new one works', () => {
  const w = load({ props: { API_KEY: 'oldkey123456' } });
  const newKey = w.ctx.rotateApiKey();
  assert.ok(newKey && newKey !== 'oldkey123456', 'new key expected');
  const call = key => JSON.parse(w.ctx.doPost({ postData: { contents: JSON.stringify({ action: 'ping', args: [], key }) } }).getContent());
  assert.strictEqual(call('oldkey123456').error, 'UNAUTHORIZED');
  assert.strictEqual(call(newKey).ok, true);
});

// Caching
test('pets data with lots of Thai text is still cached (second load does not reopen the sheet)', () => {
  const sheets = fixtureSheets();
  const thai = 'ให้อาหารเปียกครึ่งซองตอนเช้าและเย็น เปลี่ยนน้ำทุกวัน '.repeat(10);
  for (let i = 0; i < 120; i++) {
    const id = 'c' + String(i).padStart(7, '0');
    sheets['Animals Lover'].rows.push([id, 'แมว ' + i, 'Cat', '', 'เจ้าของ', '', '', '']);
    sheets.PetCareLog.rows.push(['l' + String(i).padStart(7, '0'), id, '', '', 'เช้า', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', thai, thai]);
  }
  const w = load({ sheets });
  w.ctx.getPetSitterData();
  const opened = w.stats.openById;
  w.next().getPetSitterData();
  assert.strictEqual(w.stats.openById, opened, 'second call rebuilt the data instead of using the cache');
});

test('Refresh (force) also refreshes extra photos added outside the app', () => {
  const w = load();
  assert.strictEqual(w.ctx.getPetExtraPhotos('aaaa1111').length, 1);
  w.sheets.AnimalPhotos.rows.push(['ph000002', 'aaaa1111', 'AnimalPhotos_Images/ph000002.Photo.2.jpg']);
  w.folders[w.ctx.__t.CONFIG.ANIMAL_PHOTOS_FOLDER_ID].push({ name: 'ph000002.Photo.2.jpg', id: 'PHOTO0000002_xxxxxxxxxxxxx' });
  w.next().getPetSitterData(true);
  assert.strictEqual(w.next().getPetExtraPhotos('aaaa1111').length, 2);
});

// Pets
test('the Animals Lover Note (buzzer / lockbox) is returned even when the pet has a care log', () => {
  const w = load();
  assert.strictEqual(pet(w, 'aaaa1111').sheetNote, 'Buzz 1111 lockbox 0000');
});

test('a pet without a care log still has its Animals Lover note in `note` (older app versions read only that)', () => {
  const w = load();
  assert.strictEqual(pet(w, 'cccc3333').note, 'Gate code 4321');
});

test('care summary on the card includes key return and door instructions', () => {
  const w = load();
  const note = pet(w, 'aaaa1111').note;
  assert.ok(note.includes('Lockbox 1234'), note);
  assert.ok(note.includes('Keep balcony closed'), note);
  assert.ok(note.includes('Under bed'), note);
});

test('a blank category stays blank (editing must not write "Pet" into the sheet)', () => {
  const w = load();
  const p = pet(w, 'bbbb2222');
  w.ctx.updateAnimal({ id: p.id, name: p.name, category: p.category, owner: p.owner, location: p.location, room: p.room, careDetail: {} });
  assert.strictEqual(row(w, 'Animals Lover', 'bbbb2222')[2], '');
});

test('editing a pet does not overwrite the PetCareLog address with the room number', () => {
  const w = load();
  w.ctx.updateAnimal(mochiEdit());
  assert.strictEqual(row(w, 'PetCareLog', 'aaaa1111', 2)[2], '100 Fake St. Buzz 2222. Room 304');
});

test('the PetCareLog address is saved from its own field', () => {
  const w = load();
  w.ctx.updateAnimal(mochiEdit({ careDetail: { addressUnit: '100 Fake St, buzz 9999' } }));
  assert.strictEqual(row(w, 'PetCareLog', 'aaaa1111', 2)[2], '100 Fake St, buzz 9999');
});

test('the Animals Lover Note can be edited', () => {
  const w = load();
  w.ctx.updateAnimal(mochiEdit({ note: 'Bz 5555' }));
  assert.strictEqual(row(w, 'Animals Lover', 'aaaa1111')[7], 'Bz 5555');
});

test('regression: saving without a note field leaves the Animals Lover Note untouched', () => {
  const w = load();
  w.ctx.updateAnimal(mochiEdit());
  assert.strictEqual(row(w, 'Animals Lover', 'aaaa1111')[7], 'Buzz 1111 lockbox 0000');
});

test('regression: editing a pet keeps placement photos, trash bin columns and the wet-food checkbox', () => {
  const w = load();
  w.ctx.updateAnimal(mochiEdit());
  const r = row(w, 'PetCareLog', 'aaaa1111', 2);
  assert.strictEqual(r[5], true);
  assert.strictEqual(r[7], 'PetCareLog_Images/log00001.PlacementPhoto.1.jpg');
  assert.strictEqual(r[12], 'Under sink');
  assert.strictEqual(r[14], 'PetCareLog_Images/log00001.PlacementPhoto.2.jpg');
  assert.strictEqual(r[15], 'Genie');
});

// Jobs
test('saving a job under a different pet than its own is refused', () => {
  const w = load();
  assert.throws(() => w.ctx.saveJob({ jobId: 'job00001', petId: 'bbbb2222', serviceType: 'Boarding', startDate: '2026-02-26', endDate: '2026-03-09', price: 1 }));
  assert.strictEqual(row(w, 'Jobs', 'job00001')[1], 'aaaa1111');
  assert.strictEqual(row(w, 'Jobs', 'job00001')[6], 138);
});

test('a new job without sessions gets the number of days (inclusive)', () => {
  const w = load();
  w.ctx.saveJob({ petId: 'aaaa1111', serviceType: 'Boarding', startDate: '2026-12-22', endDate: '2027-01-03', price: 600 });
  assert.strictEqual(w.sheets.Jobs.rows[w.sheets.Jobs.rows.length - 1][3], 13);
});

test('a new job keeps the sessions entered', () => {
  const w = load();
  w.ctx.saveJob({ petId: 'aaaa1111', serviceType: 'Walking', startDate: '2026-12-22', endDate: '2026-12-24', sessions: 5, price: 50 });
  assert.strictEqual(w.sheets.Jobs.rows[w.sheets.Jobs.rows.length - 1][3], 5);
});

test('editing a job updates its sessions when given', () => {
  const w = load();
  w.ctx.saveJob({ jobId: 'job00002', petId: 'bbbb2222', serviceType: 'Dropin Visit', startDate: '2026-04-04', endDate: '2026-04-05', sessions: 2, price: 30 });
  assert.strictEqual(row(w, 'Jobs', 'job00002')[3], 2);
});

test('regression: editing a job without sessions keeps the stored value', () => {
  const w = load();
  w.ctx.saveJob({ jobId: 'job00002', petId: 'bbbb2222', serviceType: 'Dropin Visit', startDate: '2026-04-04', endDate: '2026-04-06', price: 40 });
  assert.strictEqual(row(w, 'Jobs', 'job00002')[3], 3);
});

test('getPetJobs returns sessions', () => {
  const w = load();
  assert.strictEqual(w.ctx.getPetJobs('aaaa1111')[0].sessions, 12);
});

// Products / photos / poker regressions
test('regression: unticking "sold" clears the sale date and price', () => {
  const w = load();
  w.ctx.updateProduct({ id: 'prod0001', name: 'Tent', cost: 0, postPrice: 70, sold: false });
  const r = row(w, 'Products', 'prod0001');
  assert.deepStrictEqual([r[7], r[8]], ['', '']);
  assert.strictEqual(plain(w.ctx.getProducts(true))[0].sold, false);
});

test('regression: sending the same extra photo twice saves one row', () => {
  const w = load();
  const data = { petId: 'aaaa1111', photoId: 'abcdef12', image: { base64: 'x', mimeType: 'image/jpeg', fileName: 'p.jpg' } };
  w.ctx.uploadExtraPhoto(data);
  w.ctx.uploadExtraPhoto(data);
  assert.strictEqual(w.sheets.AnimalPhotos.rows.filter(r => r[0] === 'abcdef12').length, 1);
});

test('regression: house rake is saved to Poker_HouseRake', () => {
  const w = load();
  w.ctx.addPokerBatchResults({ date: '2026-12-01', sessionId: '1', rows: [{ player: 'A', buyin: 1000, cashedOut: 800 }], rakeChips: 200, rakeNote: 'n' });
  assert.deepStrictEqual(plain(w.sheets.Poker_HouseRake.rows[1]), ['2026-12-01', '1', 200, 'n']);
});


// Delete (#3)
test('deleteJob removes the job and returns the pet\'s remaining jobs', () => {
  const w = load();
  w.ctx.saveJob({ petId: 'aaaa1111', serviceType: 'Walking', startDate: '2026-05-01', endDate: '2026-05-01', price: 10 });
  const res = w.ctx.deleteJob('job00001', 'aaaa1111');
  assert.strictEqual(row(w, 'Jobs', 'job00001'), undefined);
  assert.strictEqual(res.jobs.length, 1);
  assert.strictEqual(res.jobs[0].type, 'Walking');
});

test('deleteJob refuses a job that belongs to another pet', () => {
  const w = load();
  assert.throws(() => w.ctx.deleteJob('job00001', 'bbbb2222'), /สัตว์ตัวอื่น/);
  assert.ok(row(w, 'Jobs', 'job00001'));
});

test('deleteExtraPhoto removes the row and moves the Drive file to the trash', () => {
  const w = load();
  const url = w.ctx.getPetExtraPhotos('aaaa1111')[0];
  const res = w.ctx.deleteExtraPhoto('aaaa1111', url);
  assert.strictEqual(row(w, 'AnimalPhotos', 'ph000001'), undefined);
  assert.deepStrictEqual(plain(w.stats.trashed), ['PHOTO0000001_xxxxxxxxxxxxx']);
  assert.strictEqual(res.photos.length, 0);
});

test('deleteExtraPhoto refuses a photo of another pet', () => {
  const w = load();
  const url = w.ctx.getPetExtraPhotos('aaaa1111')[0];
  assert.throws(() => w.ctx.deleteExtraPhoto('bbbb2222', url), /สัตว์ตัวอื่น/);
  assert.ok(row(w, 'AnimalPhotos', 'ph000001'));
  assert.strictEqual(w.stats.trashed.length, 0);
});

test('the app can call deleteJob and deleteExtraPhoto through the API', () => {
  const w = load({ props: { API_KEY: 'k' } });
  assert.strictEqual(api(w, 'deleteJob', ['job00002', 'bbbb2222']).ok, true);
  const url = w.ctx.getPetExtraPhotos('aaaa1111')[0];
  assert.strictEqual(api(w, 'deleteExtraPhoto', ['aaaa1111', url]).ok, true);
});

// Earned vs booked ahead (#4)
test('revenue from days after today is counted as booked ahead, not earned', () => {
  const w = load();
  w.sheets.Jobs.rows = w.sheets.Jobs.rows.slice(0, 1).concat([
    ['jobpast1', 'aaaa1111', 'Boarding', 3, '2020-01-01', '2020-01-03', 30, '', '', '', '', ''],
    ['jobspan1', 'aaaa1111', 'Dropin Visit', 3, dayOffset(-1), dayOffset(1), 30, '', '', '', '', ''],
    ['jobfutr1', 'aaaa1111', 'Walking', 2, '2099-01-01', '2099-01-02', 20, '', '', '', '', '']
  ]);
  const s = plain(w.ctx.getRevenueSummary(true));
  assert.strictEqual(Math.round(s.totalPetEarned * 100) / 100, 50);
  assert.strictEqual(Math.round(s.totalPetBooked * 100) / 100, 30);
  assert.strictEqual(s.monthlyData['2020-01'].PetBooked, 0);
  assert.strictEqual(s.monthlyData['2099-01'].PetBooked, 20);
  const bookedAllMonths = Object.keys(s.monthlyData).reduce((t, k) => t + (s.monthlyData[k].PetBooked || 0), 0);
  assert.strictEqual(Math.round(bookedAllMonths * 100) / 100, 30);
});

test('items sold are counted in the month they were sold, so a year can be counted', () => {
  const w = load();
  w.sheets.Products.rows = w.sheets.Products.rows.slice(0, 1).concat([
    ['prodA001', 'Chair', '', '2025-10-01', 5, '', 0, '2025-11-20', 15, ''],
    ['prodA002', 'Lamp', '', '2026-01-01', 10, '', 0, '2026-03-02', 25, ''],
    ['prodA003', 'Desk', '', '2026-01-01', 10, '', 0, '2026-03-28', 15, ''],
    ['prodA004', 'Rug', '', '2026-01-01', 10, '', 30, '', '', '']
  ]);
  const s = plain(w.ctx.getRevenueSummary(true));
  assert.strictEqual(s.soldCount, 3);
  assert.strictEqual(s.monthlyData['2025-11'].SoldCount, 1);
  assert.strictEqual(s.monthlyData['2026-03'].SoldCount, 2);
});

// ---------- shrink old product photos ----------
const thumbServer = (w, sizes) => {   // fake Drive thumbnail: answers a small JPEG per file id
  w.net.handler = url => {
    const id = decodeURIComponent(url.split('id=')[1]);
    if (!(id in sizes)) return { getResponseCode: () => 404, getBlob: () => null };
    return { getResponseCode: () => 200, getBlob: () => ({ name: '', setName(n) { this.name = n; return this; }, getBytes: () => 'x'.repeat(sizes[id]), getContentType: () => 'image/jpeg' }) };
  };
};

test('shrinkOldProductPhotos replaces big product photos with small copies and keeps the sheet pointing at them', () => {
  const w = load();
  const C = w.ctx.__t.CONFIG;
  w.folders[C.PRODUCTS_FOLDER_ID] = [
    { name: 'prod0001.Picture.1.jpg', id: 'BIGPATH00000000000000001', size: 3000000 },     // sheet uses the file name
    { name: 'prod0002.Picture.5.jpg', id: 'BIGURL000000000000000002', size: 2000000 },     // sheet uses the lh3 link
    { name: 'prod0003.Picture.9.jpg', id: 'SMALL0000000000000000003', size: 90000 },       // already small
    { name: 'notes.pdf', id: 'PDF00000000000000000004', size: 5000000, mime: 'application/pdf' }];
  w.sheets.Products.rows.push(['prod0002', 'Lamp', 'https://lh3.googleusercontent.com/d/BIGURL000000000000000002', '2026-01-01', 5, '', 0, '', '', '']);
  thumbServer(w, { BIGPATH00000000000000001: 120000, BIGURL000000000000000002: 100000, SMALL0000000000000000003: 80000, PDF00000000000000000004: 1000 });
  const r = plain(w.ctx.shrinkOldProductPhotos());
  assert.strictEqual(r.shrunk, 2, JSON.stringify(r));
  assert.deepStrictEqual(w.stats.trashed.sort(), ['BIGPATH00000000000000001', 'BIGURL000000000000000002']);
  const files = w.folders[C.PRODUCTS_FOLDER_ID];
  const copy1 = files.find(f => f.name === 'prod0001.Picture.1.jpg' && f.id !== 'BIGPATH00000000000000001');
  assert.ok(copy1 && copy1.size === 120000, 'same name, small copy');
  assert.strictEqual(w.sheets.Products.rows[1][2], 'Products_Images/prod0001.Picture.1.jpg', 'name-based path still matches');
  const copy2 = files.find(f => f.name === 'prod0002.Picture.5.jpg' && f.id !== 'BIGURL000000000000000002');
  assert.strictEqual(w.sheets.Products.rows[2][2], 'https://lh3.googleusercontent.com/d/' + copy2.id, 'link moved to the small copy');
  assert.ok(w.net.calls.every(c => c.url.indexOf('PDF0000') < 0 && c.url.indexOf('SMALL000') < 0), 'small files and non-images are not touched');
  // the app shows the small copies
  w.next();
  const p = plain(w.ctx.getProducts(true)).find(x => x.id === 'prod0001');
  assert.ok(p.image.indexOf(copy1.id) >= 0, p.image);
});

test('shrinkOldProductPhotos leaves a photo alone when Drive has no smaller version', () => {
  const w = load();
  const C = w.ctx.__t.CONFIG;
  w.folders[C.PRODUCTS_FOLDER_ID] = [{ name: 'prod0001.Picture.1.jpg', id: 'BIGPATH00000000000000001', size: 400000 }];
  thumbServer(w, {});
  const r = plain(w.ctx.shrinkOldProductPhotos());
  assert.strictEqual(r.shrunk, 0);
  assert.strictEqual(w.stats.trashed.length, 0);
});

// ---------- Rooms (Boarding room booking) ----------
const booking = (petId, room, from, fromTime, to, toTime, extra) => Object.assign({
  petId, serviceType: 'Boarding', room, startDate: from, checkInTime: fromTime, endDate: to, checkOutTime: toTime, price: 50
}, extra || {});
const lastJobRow = w => w.sheets.Jobs.rows[w.sheets.Jobs.rows.length - 1];
const roomJob = (res, room) => plain(res.jobs).find(j => j.room === room);

test('first use creates the Rooms sheet with BR1, BR2 and LV open', () => {
  const w = load();
  const d = plain(w.ctx.getRooms());
  assert.deepStrictEqual(d.rooms.map(r => [r.name, r.open]), [['BR1', true], ['BR2', true], ['LV', true]]);
  assert.ok(w.sheets.Rooms, 'Rooms sheet was not created');
});

test('a Boarding job saves its room and check-in/out times in Jobs columns M-O', () => {
  const w = load();
  const res = w.ctx.saveJob(booking('aaaa1111', 'BR1', dayOffset(10), '14:00', dayOffset(12), '11:00'));
  assert.deepStrictEqual(plain(lastJobRow(w).slice(12, 15)), ['BR1', '14:00', '11:00']);
  assert.deepStrictEqual(plain(w.sheets.Jobs.rows[0].slice(12, 15)), ['Room', 'Check-in Time', 'Check-out Time']);
  const job = roomJob(res, 'BR1');
  assert.deepStrictEqual([job.checkInTime, job.checkOutTime], ['14:00', '11:00']);
});

test('times are written as text so Sheets does not turn them into time values', () => {
  const w = load();
  w.ctx.saveJob(booking('aaaa1111', 'BR1', dayOffset(10), '14:00', dayOffset(12), '11:00'));
  const r = w.sheets.Jobs.rows.length;
  assert.ok(w.sheets.Jobs.formats.some(f => f.f === '@' && f.r === r && f.c <= 14 && f.c + f.nc - 1 >= 15), 'check-in/out cells not formatted as text');
});

test('the room schedule lists bookings with pet name and owner', () => {
  const w = load();
  w.ctx.saveJob(booking('aaaa1111', 'BR2', dayOffset(3), '09:00', dayOffset(5), '18:00'));
  const b = plain(w.next().getRooms()).bookings.find(x => x.room === 'BR2');
  assert.deepStrictEqual([b.petName, b.owner, b.startDate, b.startTime, b.endDate, b.endTime],
    ['Mochi', 'Ann', dayOffset(3), '09:00', dayOffset(5), '18:00']);
});

test('another household cannot book a room that is taken at overlapping times', () => {
  const w = load();
  w.ctx.saveJob(booking('aaaa1111', 'BR1', dayOffset(10), '14:00', dayOffset(12), '11:00'));
  assert.throws(() => w.ctx.saveJob(booking('bbbb2222', 'BR1', dayOffset(11), '10:00', dayOffset(13), '10:00')), /ไม่ว่าง[\s\S]*Mochi/);
});

test('pets of the same household can share a room', () => {
  const w = load();
  w.sheets['Animals Lover'].rows.push(['dddd4444', 'Nori', 'Cat', '', 'Ann', '', '', '']);
  w.ctx.saveJob(booking('aaaa1111', 'BR1', dayOffset(10), '14:00', dayOffset(12), '11:00'));
  w.ctx.saveJob(booking('dddd4444', 'BR1', dayOffset(10), '14:00', dayOffset(12), '11:00'));
  assert.strictEqual(plain(w.ctx.getRooms()).bookings.filter(b => b.room === 'BR1').length, 2);
});

test('a room can be booked again the same day after the previous guest checks out', () => {
  const w = load();
  w.ctx.saveJob(booking('aaaa1111', 'BR1', dayOffset(10), '14:00', dayOffset(12), '11:00'));
  w.ctx.saveJob(booking('bbbb2222', 'BR1', dayOffset(12), '15:00', dayOffset(14), '11:00'));
  assert.strictEqual(plain(w.ctx.getRooms()).bookings.filter(b => b.room === 'BR1').length, 2);
});

test('a booking without times takes the whole first and last day', () => {
  const w = load();
  w.ctx.saveJob(booking('aaaa1111', 'BR1', dayOffset(10), '', dayOffset(12), ''));
  assert.throws(() => w.ctx.saveJob(booking('bbbb2222', 'BR1', dayOffset(12), '20:00', dayOffset(14), '11:00')), /ไม่ว่าง/);
});

test('editing a booking does not clash with itself', () => {
  const w = load();
  const job = roomJob(w.ctx.saveJob(booking('aaaa1111', 'BR1', dayOffset(10), '14:00', dayOffset(12), '11:00')), 'BR1');
  w.ctx.saveJob(booking('aaaa1111', 'BR1', dayOffset(10), '12:00', dayOffset(13), '11:00', { jobId: job.jobId }));
  assert.deepStrictEqual(plain(row(w, 'Jobs', job.jobId).slice(12, 15)), ['BR1', '12:00', '11:00']);
});

test('check-out must be after check-in', () => {
  const w = load();
  assert.throws(() => w.ctx.saveJob(booking('aaaa1111', 'BR1', dayOffset(10), '14:00', dayOffset(10), '11:00')), /เวลาออก/);
});

test('a booking in a room that does not exist is refused', () => {
  const w = load();
  assert.throws(() => w.ctx.saveJob(booking('aaaa1111', 'BR9', dayOffset(3), '', dayOffset(4), '')), /ไม่พบห้อง/);
});

test('a closed room takes no new bookings, but a booking already there can still be edited', () => {
  const w = load();
  const job = roomJob(w.ctx.saveJob(booking('aaaa1111', 'LV', dayOffset(10), '14:00', dayOffset(12), '11:00')), 'LV');
  w.ctx.saveRoom({ name: 'LV', open: false });
  assert.throws(() => w.ctx.saveJob(booking('bbbb2222', 'LV', dayOffset(20), '14:00', dayOffset(22), '11:00')), /ปิด/);
  w.ctx.saveJob(booking('aaaa1111', 'LV', dayOffset(10), '14:00', dayOffset(12), '11:00', { jobId: job.jobId, price: 99 }));
  assert.strictEqual(row(w, 'Jobs', job.jobId)[6], 99);
});

test('a room cannot be booked during a closure, but can right after it ends', () => {
  const w = load();
  w.ctx.saveRoomClosure({ room: 'BR2', startDate: dayOffset(5), startTime: '08:00', endDate: dayOffset(7), endTime: '20:00', reason: 'repair' });
  assert.throws(() => w.ctx.saveJob(booking('aaaa1111', 'BR2', dayOffset(6), '14:00', dayOffset(8), '11:00')), /ปิด[\s\S]*repair/);
  w.ctx.saveJob(booking('aaaa1111', 'BR2', dayOffset(7), '21:00', dayOffset(8), '11:00'));
  assert.ok(plain(w.ctx.getRooms()).bookings.some(b => b.room === 'BR2'));
});

test('a closure cannot cover an existing booking', () => {
  const w = load();
  w.ctx.saveJob(booking('aaaa1111', 'BR1', dayOffset(10), '14:00', dayOffset(12), '11:00'));
  assert.throws(() => w.ctx.saveRoomClosure({ room: 'BR1', startDate: dayOffset(11), endDate: dayOffset(11), reason: 'guests' }), /Mochi/);
});

test('closures are listed and can be edited and deleted', () => {
  const w = load();
  let d = plain(w.ctx.saveRoomClosure({ room: 'BR2', startDate: dayOffset(5), startTime: '08:00', endDate: dayOffset(7), endTime: '20:00', reason: 'repair' }).roomData);
  const c = d.closures[0];
  assert.deepStrictEqual([c.room, c.startDate, c.startTime, c.endDate, c.endTime, c.reason], ['BR2', dayOffset(5), '08:00', dayOffset(7), '20:00', 'repair']);
  d = plain(w.ctx.saveRoomClosure(Object.assign({}, c, { reason: 'painting' })).roomData);
  assert.deepStrictEqual(d.closures.map(x => x.reason), ['painting']);
  d = plain(w.ctx.deleteRoomClosure(c.closureId).roomData);
  assert.strictEqual(d.closures.length, 0);
});

test('rooms can be added (no duplicates) and switched closed and open', () => {
  const w = load();
  let d = plain(w.ctx.saveRoom({ name: 'BR3', isNew: true }).roomData);
  assert.deepStrictEqual(d.rooms.map(r => r.name), ['BR1', 'BR2', 'LV', 'BR3']);
  assert.throws(() => w.ctx.saveRoom({ name: 'br3', isNew: true }), /มีห้อง/);
  d = plain(w.ctx.saveRoom({ name: 'BR3', open: false }).roomData);
  assert.strictEqual(d.rooms.find(r => r.name === 'BR3').open, false);
  d = plain(w.ctx.saveRoom({ name: 'BR3', open: true }).roomData);
  assert.strictEqual(d.rooms.find(r => r.name === 'BR3').open, true);
});

test('a room with a current or upcoming booking cannot be deleted', () => {
  const w = load();
  w.ctx.saveJob(booking('aaaa1111', 'BR2', dayOffset(3), '14:00', dayOffset(5), '11:00'));
  assert.throws(() => w.ctx.deleteRoom('BR2'), /Mochi/);
  assert.ok(plain(w.ctx.getRooms()).rooms.some(r => r.name === 'BR2'));
});

test('deleting a room removes it and its closures; past bookings keep the room name', () => {
  const w = load();
  w.ctx.getRooms();
  w.sheets.Jobs.rows.push(['job00009', 'aaaa1111', 'Boarding', 3, dayOffset(-20), dayOffset(-18), 90, '', '', '', '', '', 'LV', '14:00', '11:00']);
  w.ctx.saveRoomClosure({ room: 'LV', startDate: dayOffset(30), endDate: dayOffset(31), reason: 'x' });
  const d = plain(w.ctx.deleteRoom('LV').roomData);
  assert.deepStrictEqual(d.rooms.map(r => r.name), ['BR1', 'BR2']);
  assert.strictEqual(d.closures.length, 0);
  assert.strictEqual(row(w, 'Jobs', 'job00009')[12], 'LV');
});

test('non-Boarding jobs never keep a room', () => {
  const w = load();
  w.ctx.saveJob(booking('aaaa1111', 'BR1', dayOffset(3), '10:00', dayOffset(3), '11:00', { serviceType: 'Dropin Visit' }));
  const r = lastJobRow(w);
  assert.deepStrictEqual([r[12], r[13], r[14]].map(v => v || ''), ['', '', '']);
});

test('regression: saving a job from an older app version (no room fields) keeps the stored room', () => {
  const w = load();
  const job = roomJob(w.ctx.saveJob(booking('aaaa1111', 'BR1', dayOffset(10), '14:00', dayOffset(12), '11:00')), 'BR1');
  w.ctx.saveJob({ jobId: job.jobId, petId: 'aaaa1111', serviceType: 'Boarding', startDate: dayOffset(10), endDate: dayOffset(12), price: 70 });
  assert.deepStrictEqual(plain(row(w, 'Jobs', job.jobId).slice(12, 15)), ['BR1', '14:00', '11:00']);
});

test('times typed into the sheet by hand (time values) are read as HH:mm', () => {
  const w = load();
  const sheetTime = (h, m) => vm.runInContext('new Date(1899, 11, 30, ' + h + ', ' + m + ')', w.ctx); // a Date made inside Apps Script
  w.sheets.Jobs.rows.push(['job00010', 'aaaa1111', 'Boarding', 2, dayOffset(40), dayOffset(41), 60, '', '', '', '', '', 'BR1',
    sheetTime(9, 30), sheetTime(17, 0)]);
  const b = plain(w.ctx.getRooms()).bookings.find(x => x.jobId === 'job00010');
  assert.deepStrictEqual([b.startTime, b.endTime], ['09:30', '17:00']);
});

test('boarding jobs without a room are listed with an empty room so one can be assigned', () => {
  const w = load();
  w.sheets.Jobs.rows.push(['job00011', 'bbbb2222', 'Boarding', 3, dayOffset(-1), dayOffset(2), 60, '', '', '', '', '']);
  const b = plain(w.ctx.getRooms()).bookings.find(x => x.jobId === 'job00011');
  assert.strictEqual(b.room, '');
});

test('saveJob and deleteJob send back the updated room schedule', () => {
  const w = load();
  const res = w.ctx.saveJob(booking('aaaa1111', 'BR1', dayOffset(10), '14:00', dayOffset(12), '11:00'));
  assert.ok(plain(res.roomData).bookings.some(b => b.room === 'BR1'));
  const job = roomJob(res, 'BR1');
  const res2 = w.ctx.deleteJob(job.jobId, 'aaaa1111');
  assert.ok(!plain(res2.roomData).bookings.some(b => b.jobId === job.jobId));
});

test('the app can call the room functions through the API', () => {
  const w = load({ props: { API_KEY: 'k' } });
  assert.strictEqual(api(w, 'getRooms', []).ok, true);
  assert.strictEqual(api(w, 'saveRoom', [{ name: 'BR3', isNew: true }]).ok, true);
  assert.strictEqual(api(w, 'saveRoomClosure', [{ room: 'BR3', startDate: dayOffset(3), endDate: dayOffset(3) }]).ok, true);
  const c = api(w, 'getRooms', []).data.closures[0];
  assert.strictEqual(api(w, 'deleteRoomClosure', [c.closureId]).ok, true);
  assert.strictEqual(api(w, 'deleteRoom', ['BR3']).ok, true);
});

// Faster saves: clear only the caches a save affects, and patch pets/rooms instead of rebuilding them
const readsOf = w => { const o = {}; Object.keys(w.sheets).forEach(n => { o[n] = w.sheets[n].reads || 0; }); return o; };
const readsSince = (w, before) => { const o = {}; Object.keys(w.sheets).forEach(n => { const d = (w.sheets[n].reads || 0) - (before[n] || 0); if (d) o[n] = d; }); return o; };
const warm = w => { w.ctx.getPetSitterData(); w.ctx.getRooms(); w.ctx.getProducts(); w.ctx.getPokerData(); w.ctx.getRevenueSummary(); w.next(); };
const job = extra => Object.assign({ petId: 'bbbb2222', serviceType: 'Dropin Visit', startDate: '2026-05-01', endDate: '2026-05-02', price: 40 }, extra || {});

test('saving a job keeps the products and poker caches (they did not change)', () => {
  const w = load(); warm(w);
  w.ctx.saveJob(job());
  w.next();
  const before = readsOf(w);
  w.ctx.getProducts(); w.ctx.getPokerData();
  assert.deepStrictEqual(readsSince(w, before), {});
});

test('saving a job with warm caches reads the Jobs sheet once and does not re-read Animals or the care log', () => {
  const w = load(); warm(w);
  const before = readsOf(w);
  w.ctx.saveJob(job());
  assert.deepStrictEqual(readsSince(w, before), { Jobs: 1 });
});

test('after a new job the pets list (returned and cached) shows the new revenue and newest date', () => {
  const w = load(); warm(w);
  const res = w.ctx.saveJob(job({ startDate: '2026-06-10', endDate: '2026-06-10', price: 40, tip: 5 }));
  const p = plain(res.pets).find(x => x.id === 'bbbb2222');
  assert.strictEqual(p.totalRevenue, 37.8 + 45);
  assert.strictEqual(p.sortDateKey, '2026-06-10');
  w.next();
  assert.strictEqual(plain(pet(w, 'bbbb2222')).totalRevenue, 37.8 + 45);
});

test('patched pets and rooms after each job save or delete match a full fresh load', () => {
  const w = load(); warm(w);
  const same = (res, petId, what) => {
    w.next();
    assert.deepStrictEqual(plain(w.ctx.getPetSitterData()), plain(res.pets), what + ': cached pets differ from the reply');
    assert.deepStrictEqual(plain(w.ctx.getRooms()), plain(res.roomData), what + ': cached rooms differ from the reply');
    w.next();
    assert.deepStrictEqual(plain(res.pets), plain(w.ctx.getPetSitterData(true)), what + ': pets differ from a fresh load');
    assert.deepStrictEqual(plain(res.roomData), plain(w.ctx.getRooms(true)), what + ': rooms differ from a fresh load');
    assert.deepStrictEqual(plain(res.jobs), plain(w.ctx.getPetJobs(petId)), what + ': jobs differ from a fresh load');
    w.next();
  };
  const r1 = w.ctx.saveJob(booking('cccc3333', 'BR2', dayOffset(3), '15:00', dayOffset(5), '10:00', { price: 90 }));
  same(r1, 'cccc3333', 'new booking');
  const kumo = roomJob(r1, 'BR2');
  same(w.ctx.saveJob(job({ jobId: 'job00002', petId: 'bbbb2222', price: 99, tip: 7, pickupPrice: 3, cost: 2, sessions: 4, note: 'edited' })), 'bbbb2222', 'edit');
  same(w.ctx.saveJob(Object.assign(booking('cccc3333', 'BR1', dayOffset(3), '16:00', dayOffset(6), '09:00'), { jobId: kumo.jobId })), 'cccc3333', 'move room');
  same(w.ctx.saveJob(job({ jobId: kumo.jobId, petId: 'cccc3333' })), 'cccc3333', 'boarding to drop-in');
  same(w.ctx.deleteJob('job00001', 'aaaa1111'), 'aaaa1111', 'delete');
});

test('saving a job with cold caches still sends back pets and the room schedule', () => {
  const w = load();
  const res = w.ctx.saveJob(booking('aaaa1111', 'BR1', dayOffset(10), '14:00', dayOffset(12), '11:00'));
  assert.ok(plain(res.pets).some(p => p.id === 'aaaa1111'));
  assert.ok(plain(res.roomData).bookings.some(b => b.room === 'BR1'));
});

test('a job save clears the profit summary so new revenue shows on the dashboard', () => {
  const w = load(); warm(w);
  const before = plain(w.ctx.getRevenueSummary()).totalPetProfit;
  w.ctx.saveJob(job({ startDate: '2026-01-02', endDate: '2026-01-02', price: 10 }));
  w.next();
  assert.strictEqual(plain(w.ctx.getRevenueSummary()).totalPetProfit, before + 10);
});

test('a new job gets an ID not used by any other job', () => {
  const w = load(); warm(w);
  const res = w.ctx.saveJob(job());
  const ids = w.sheets.Jobs.rows.slice(1).map(r => String(r[0]));
  assert.strictEqual(new Set(ids).size, ids.length);
  assert.ok(plain(res.jobs).some(j => j.jobId === lastJobRow(w)[0]));
});

test('saving a product keeps the pets and rooms caches', () => {
  const w = load(); warm(w);
  w.ctx.addProduct({ name: 'Lamp', cost: 5 });
  w.next();
  const before = readsOf(w);
  w.ctx.getPetSitterData(); w.ctx.getRooms();
  assert.deepStrictEqual(readsSince(w, before), {});
});

test('saving a product clears the profit summary', () => {
  const w = load(); warm(w);
  const before = plain(w.ctx.getRevenueSummary()).totalProductProfit;
  w.ctx.addProduct({ name: 'Lamp', cost: 5, sold: true, saleDate: '2026-01-03', salePrice: 25 });
  w.next();
  assert.strictEqual(plain(w.ctx.getRevenueSummary()).totalProductProfit, before + 20);
});

test('changing a room keeps the pets and products caches', () => {
  const w = load(); warm(w);
  w.ctx.saveRoom({ name: 'BR1', open: false });
  w.next();
  const before = readsOf(w);
  w.ctx.getPetSitterData(); w.ctx.getProducts();
  assert.deepStrictEqual(readsSince(w, before), {});
});

test('editing a pet refreshes the owner shown in the room schedule', () => {
  const w = load();
  w.ctx.saveJob(booking('cccc3333', 'BR2', dayOffset(3), '15:00', dayOffset(5), '10:00'));
  warm(w);
  w.ctx.updateAnimal({ id: 'cccc3333', name: 'Kumo', category: 'Cat', owner: 'Dee', location: '7 Sample Rd', room: '' });
  w.next();
  assert.strictEqual(plain(w.ctx.getRooms()).bookings.find(b => b.petId === 'cccc3333').owner, 'Dee');
});

test('saving poker results keeps the pets cache', () => {
  const w = load(); warm(w);
  w.ctx.addPokerBatchResults({ date: '2026-03-01', rows: [{ player: 'P1', buyin: 100, cashedOut: 150 }] });
  w.next();
  const before = readsOf(w);
  w.ctx.getPetSitterData();
  assert.deepStrictEqual(readsSince(w, before), {});
});

test('a new job sent with an ID from the app is saved under that ID', () => {
  const w = load();
  const res = w.ctx.saveJob(job({ newId: 'abcd1234' }));
  assert.strictEqual(lastJobRow(w)[0], 'abcd1234');
  assert.ok(plain(res.jobs).some(j => j.jobId === 'abcd1234'));
});

test('sending the same new job twice (retry after the network dropped) saves one row', () => {
  const w = load();
  const n = w.sheets.Jobs.rows.length;
  w.ctx.saveJob(job({ newId: 'abcd1234', price: 40 }));
  w.next();
  w.ctx.saveJob(job({ newId: 'abcd1234', price: 40 }));
  assert.strictEqual(w.sheets.Jobs.rows.length, n + 1);
});

test('an app ID that belongs to another pet\'s job is refused', () => {
  const w = load();
  w.ctx.saveJob(job({ newId: 'abcd1234' }));
  assert.throws(() => w.ctx.saveJob(job({ newId: 'abcd1234', petId: 'aaaa1111' })), /สัตว์ตัวอื่น/);
});

test('an app ID that is not 8 hex characters is ignored (a new ID is made)', () => {
  const w = load();
  w.ctx.saveJob(job({ newId: 'job00001' }));
  const id = String(lastJobRow(w)[0]);
  assert.ok(/^[0-9a-f]{8}$/.test(id) && id !== 'job00001', id);
  assert.strictEqual(w.sheets.Jobs.rows.filter(r => r[0] === 'job00001').length, 1);
});

// ---------- runner ----------
// required by tests/bot.test.js: share the Apps Script stand-ins without running these tests
if (require.main !== module) { module.exports = { load, ymd, dayOffset, plain, row, BOT_FILE }; return; }
let failed = 0;
for (const t of tests) {
  try { t.fn(); console.log('PASS  ' + t.name); }
  catch (e) { failed++; console.log('FAIL  ' + t.name + '\n      ' + String(e && e.message || e).split('\n')[0]); }
}
console.log('\n' + (tests.length - failed) + '/' + tests.length + ' passed');
process.exit(failed ? 1 : 0);
