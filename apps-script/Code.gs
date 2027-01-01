/**
 * ============================================================
 *  Pet Sitter, Inventory & Poker Tracker Manager (Code.gs)
 * ============================================================
 */

const CONFIG = {
  SPREADSHEET_ID: '13xd4rQNvrmNIuQMhsEr2OBGTShxgcWxsbk9ghfMz8Xw',
  ANIMALS_LOVER_FOLDER_ID: '1QL-6aY3J3yVgi982dTB9PBfCOteShIxe', // โฟลเดอร์ Animals Lover_Images (รูปหน้าปกสัตว์)
  ANIMAL_PHOTOS_FOLDER_ID: '1Sz3uO7AaMH1x7fvQCLsHJsWdfZdkb22Q',  // โฟลเดอร์ AnimalPhotos_Images (รูปเพิ่มเติมสัตว์)
  PRODUCTS_FOLDER_ID: '1nNZ6XoFefxTW1MrGh5olGUlRNxhiQkJ4',        // โฟลเดอร์ Products_Images (รูปสินค้า)
  CARE_PHOTOS_FOLDER_ID: '1eRoMGyfwhYHKa46zzxZH1mX_DpkDdE7w',     // โฟลเดอร์ PetCareLog_Images (รูปจุดวางอาหาร/น้ำ/ถังขยะ/ทรายแมว)
  SHEETS: {
    PRODUCTS: 'Products',
    PETS: 'Animals Lover',
    JOBS: 'Jobs',
    PHOTOS: 'AnimalPhotos',
    CARE_LOG: 'PetCareLog',
    POKER: 'Poker',
    POKER_RAKE: 'Poker_HouseRake',
    ROOMS: 'Rooms',                 // ห้องรับ Boarding (BR1 / BR2 / LV) — สร้างให้อัตโนมัติครั้งแรก
    ROOM_CLOSURES: 'RoomClosures'   // ช่วงวัน-เวลาที่ปิดห้อง (ซ่อม / มีแขก / ไม่อยู่)
  },
  CHIPS_PER_CAD: 100   // 100 Chips = C$1
};

// ลิงก์ /exec ใช้เป็น API ให้หน้าเว็บบน GitHub Pages เท่านั้น (doPost + รหัสเข้าใช้)
// ห้ามเสิร์ฟหน้าเว็บด้วย HtmlService: หน้าแบบนั้นเรียกฟังก์ชันฝั่งเซิร์ฟเวอร์ได้ทุกตัวผ่าน google.script.run
// โดยไม่ต้องใช้รหัส และลิงก์ /exec อยู่ในโค้ดบน GitHub ที่เป็น Public
function doGet() {
  return ContentService.createTextOutput('VanBiz API — เปิดแอปที่ https://thampofficial.github.io/VanBiz/')
    .setMimeType(ContentService.MimeType.TEXT);
}

function ss_() {
  return CONFIG.SPREADSHEET_ID ? SpreadsheetApp.openById(CONFIG.SPREADSHEET_ID) : SpreadsheetApp.getActiveSpreadsheet();
}

// ใช้ timezone ของชีต เพื่อให้วันที่ที่อ่านจากชีตไม่เลื่อนวัน
let cachedTz_ = null;
function tz_() {
  if (cachedTz_) return cachedTz_;
  try { cachedTz_ = ss_().getSpreadsheetTimeZone(); } catch (e) {}
  if (!cachedTz_) cachedTz_ = Session.getScriptTimeZone();
  return cachedTz_;
}

// ล็อกการเขียน ป้องกันเขียนชนกันเมื่อเปิดหลายเครื่องพร้อมกัน
function withLock_(fn) {
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try { return fn(); } finally { lock.releaseLock(); }
}

// สร้าง ID แบบ 8 ตัวอักษร hex (รูปแบบเดียวกับข้อมูลเดิมในชีต) และไม่ซ้ำกับคอลัมน์ A
function newId_(sh) {
  const existing = {};
  if (sh && sh.getLastRow() >= 2) {
    sh.getRange(2, 1, sh.getLastRow() - 1, 1).getValues().forEach(r => { existing[toText_(r[0]).toLowerCase()] = true; });
  }
  let id;
  do { id = Utilities.getUuid().replace(/-/g, '').substring(0, 8); } while (existing[id]);
  return id;
}

function findRowById_(sh, id, col) {
  const lastRow = sh.getLastRow();
  if (lastRow < 2 || id === null || id === undefined || id === '') return 0;
  const target = String(id).trim().toLowerCase();
  const ids = sh.getRange(2, col || 1, lastRow - 1, 1).getValues();
  for (let i = 0; i < ids.length; i++) {
    if (toText_(ids[i][0]).toLowerCase() === target) return i + 2;
  }
  return 0;
}

// ดึง Drive file ID จากลิงก์ทุกรูปแบบ (drive / docs / lh3)
function extractDriveId_(s) {
  const str = String(s || '').trim();
  const m = str.match(/drive\.google\.com\/.*?(?:\/d\/|[?&]id=)([-\w]{20,})/) ||
            str.match(/docs\.google\.com\/.*?\/d\/([-\w]{20,})/) ||
            str.match(/googleusercontent\.com\/d\/([-\w]{20,})/);
  return m ? m[1] : '';
}

// หา file ID จาก path แบบ "Folder_Images/xxx.jpg" โดยเทียบชื่อไฟล์เต็มก่อน แล้วค่อยเทียบ prefix
function fileIdFromPath_(rawPath, map) {
  const rawStr = String(rawPath || '').trim();
  if (!rawStr) return '';
  const direct = extractDriveId_(rawStr);
  if (direct) return direct;
  const fileName = rawStr.split('/').pop().split('\\').pop().toLowerCase();
  if (!fileName) return '';
  if (map.full && map.full[fileName]) return map.full[fileName];
  const dotIdx = fileName.indexOf('.');
  const filePrefix = dotIdx > 0 ? fileName.substring(0, dotIdx).trim() : fileName.trim();
  return (filePrefix && map.prefix && map.prefix[filePrefix]) || '';
}

function fileExt_(fileName, mimeType) {
  const m = String(fileName || '').match(/\.([a-z0-9]{2,5})$/i);
  if (m) return m[1].toLowerCase();
  if (mimeType === 'image/png') return 'png';
  if (mimeType === 'image/webp') return 'webp';
  return 'jpg';
}

function saveImageToFolder_(image, folderId, fileName) {
  const bytes = Utilities.base64Decode(image.base64);
  const blob = Utilities.newBlob(bytes, image.mimeType || 'image/jpeg', fileName);
  const file = DriveApp.getFolderById(folderId).createFile(blob);
  try { file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW); } catch (e) {}
  return file;
}

function toText_(v) {
  if (v === null || v === undefined) return '';
  if (v instanceof Date) return Utilities.formatDate(v, tz_(), 'yyyy-MM-dd');
  return String(v).trim();
}

function toNumber_(v) {
  if (v === '' || v === null || v === undefined) return 0;
  if (typeof v === 'number') return v;
  const cleaned = String(v).replace(/[^0-9.-]/g, '');
  const n = parseFloat(cleaned);
  return isNaN(n) ? 0 : n;
}

function fmtDate_(v) {
  if (!v) return '';
  if (v instanceof Date) return Utilities.formatDate(v, tz_(), 'yyyy-MM-dd');
  const s = String(v).trim();
  if (!s) return '';
  const m = s.match(/^(\d{4}-\d{2}-\d{2})/);
  if (m) return m[1];
  const d = new Date(s);
  return isNaN(d.getTime()) ? s : Utilities.formatDate(d, tz_(), 'yyyy-MM-dd');
}

// เวลาแบบ HH:mm — รับทั้งข้อความ "9:30" และค่าเวลาที่พิมพ์ลงชีตเอง (Sheets เก็บเป็น Date)
function fmtTime_(v) {
  if (v === null || v === undefined || v === '') return '';
  if (v instanceof Date) return Utilities.formatDate(v, tz_(), 'HH:mm');
  const m = String(v).trim().match(/^(\d{1,2}):(\d{2})/);
  if (!m) return '';
  const h = parseInt(m[1], 10), min = parseInt(m[2], 10);
  if (h > 23 || min > 59) return '';
  return String(h).padStart(2, '0') + ':' + m[2];
}

function parseDate_(v) {
  if (!v) return null;
  const s = fmtDate_(v);
  const m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return new Date(parseInt(m[1], 10), parseInt(m[2], 10) - 1, parseInt(m[3], 10));
  return null;
}

// ============================================================
//  แคช (CacheService) — ทำให้โหลดเร็ว ไม่ต้องสแกน Drive / อ่านชีตทุกครั้ง
// ============================================================
// CacheService เก็บได้ไม่เกิน 100KB ต่อ key จึงแบ่งเป็นชิ้น — นับเป็นตัวอักษร แต่ภาษาไทย 1 ตัว = 3 ไบต์
// 25,000 ตัวอักษร × 3 ไบต์ = 75KB จึงยังไม่เกินแม้ข้อความเป็นภาษาไทยทั้งหมด
const CACHE_CHUNK_ = 25000;
const DATA_TTL_ = 600;        // ข้อมูลชีต: 10 นาที (กดรีเฟรชเพื่อดึงใหม่ทันที)
const MAP_TTL_ = 21600;       // รายชื่อไฟล์รูปใน Drive: 6 ชั่วโมง
const DATA_KEYS_ = ['pets', 'products', 'summary', 'poker', 'photos', 'rooms'];

function cacheGetJson_(key) {
  try {
    const cache = CacheService.getScriptCache();
    const meta = cache.get(key + ':n');
    if (!meta) return null;
    const n = parseInt(meta, 10);
    const keys = [];
    for (let i = 0; i < n; i++) keys.push(key + ':' + i);
    const parts = cache.getAll(keys);
    let str = '';
    for (let i = 0; i < n; i++) {
      const part = parts[key + ':' + i];
      if (part === undefined || part === null) return null;
      str += part;
    }
    return JSON.parse(str);
  } catch (e) { return null; }
}

function cachePutJson_(key, obj, ttl) {
  try {
    const str = JSON.stringify(obj);
    const map = {};
    let n = 0;
    for (let i = 0; i < str.length; i += CACHE_CHUNK_) map[key + ':' + (n++)] = str.substring(i, i + CACHE_CHUNK_);
    map[key + ':n'] = String(n);
    CacheService.getScriptCache().putAll(map, ttl || DATA_TTL_);
  } catch (e) {}
}

function cacheRemove_(keys) {
  try { CacheService.getScriptCache().removeAll(keys.map(k => k + ':n')); } catch (e) {}
}

// ล้างแคชเฉพาะข้อมูลที่การบันทึกนั้นกระทบ (ไม่ระบุ = ล้างทั้งหมด) — หมวดอื่นยังโหลดเร็วจากแคชได้
function invalidate_(dataKeys) {
  cacheRemove_(dataKeys || DATA_KEYS_);
}

function cached_(key, force, builder) {
  if (!force) {
    const hit = cacheGetJson_(key);
    if (hit !== null) return hit;
  }
  const val = builder();
  cachePutJson_(key, val, DATA_TTL_);
  return val;
}

// รายชื่อไฟล์ในโฟลเดอร์รูป (รวมโฟลเดอร์ย่อย) → { full: {ชื่อไฟล์: id}, prefix: {ส่วนหน้าชื่อ: id} }
const folderMaps_ = {};
const missedMaps_ = {};
function markMiss_(map) { if (map && map._key) missedMaps_[map._key] = true; }
function getFolderMap_(key, folderId, fresh) {
  if (!fresh && folderMaps_[key]) return folderMaps_[key];
  if (!fresh) {
    const hit = cacheGetJson_(key);
    if (hit) { hit.fromCache = true; hit._key = key; folderMaps_[key] = hit; return hit; }
  }
  const full = {}, prefix = {};
  function scan_(folder) {
    try {
      const files = folder.getFiles();
      while (files.hasNext()) {
        const file = files.next();
        const fName = file.getName().toLowerCase();
        const fId = file.getId();
        full[fName] = fId;
        const dotIdx = fName.indexOf('.');
        const pre = dotIdx > 0 ? fName.substring(0, dotIdx).trim() : fName.trim();
        if (pre && !prefix[pre]) prefix[pre] = fId;
      }
      const subs = folder.getFolders();
      while (subs.hasNext()) scan_(subs.next());
    } catch (e) {}
  }
  if (folderId) { try { scan_(DriveApp.getFolderById(folderId)); } catch (e) {} }
  const map = { _key: key, full: full, prefix: prefix };
  cachePutJson_(key, map, MAP_TTL_);
  folderMaps_[key] = map;
  return map;
}

function getAnimalsLoverFileMap_(fresh) { return getFolderMap_('fm_cover', CONFIG.ANIMALS_LOVER_FOLDER_ID, fresh); }
function getAnimalPhotosFileMap_(fresh) { return getFolderMap_('fm_extra', CONFIG.ANIMAL_PHOTOS_FOLDER_ID, fresh); }
function getProductsFileMap_(fresh) { return getFolderMap_('fm_products', CONFIG.PRODUCTS_FOLDER_ID, fresh); }
function getCarePhotosFileMap_(fresh) { return getFolderMap_('fm_care', CONFIG.CARE_PHOTOS_FOLDER_ID, fresh); }

// ถ้ารูปบางรูปหาไม่เจอในรายชื่อที่แคชไว้ (เช่นเพิ่งอัปโหลดผ่าน AppSheet) ให้สแกนโฟลเดอร์ใหม่หนึ่งครั้งแล้วคำนวณใหม่
// สแกนซ้ำได้ไม่เกินทุก 30 นาที (กันกรณีในชีตมี path ของไฟล์ที่ไม่มีอยู่จริง แล้วสแกนทุกครั้ง)
const RESCAN_GAP_ = 1800;
function withFreshMapOnMiss_(mapKeys, build) {
  const keys = [].concat(mapKeys);
  keys.forEach(k => { delete missedMaps_[k]; });
  let out = build();
  const cache = CacheService.getScriptCache();
  let rebuilt = false;
  keys.forEach(k => {
    const m = folderMaps_[k];
    if (missedMaps_[k] && m && m.fromCache && !cache.get(k + ':rescanned')) {
      cache.put(k + ':rescanned', '1', RESCAN_GAP_);
      delete folderMaps_[k];
      cacheRemove_([k]);
      rebuilt = true;
    }
    delete missedMaps_[k];
  });
  if (rebuilt) out = build();
  return out;
}

// เพิ่มไฟล์ที่เพิ่งอัปโหลดเข้าไปในรายชื่อที่แคชไว้ทันที (ไม่ต้องสแกนโฟลเดอร์ใหม่)
function addToFolderMap_(mapKey, file) {
  const map = folderMaps_[mapKey] || cacheGetJson_(mapKey);
  if (!map) return;
  const name = file.getName().toLowerCase();
  const id = file.getId();
  map.full[name] = id;
  const dot = name.indexOf('.');
  const pre = dot > 0 ? name.substring(0, dot) : name;
  if (pre) map.prefix[pre] = id;
  delete map.fromCache;
  map._key = mapKey;
  folderMaps_[mapKey] = map;
  cachePutJson_(mapKey, map, MAP_TTL_);
}

function resolveCoverPhotoUrl_(rawPath, mapObj, id) {
  const map = mapObj || getAnimalsLoverFileMap_();
  const fileIdMap = map.full || {};
  const prefixMap = map.prefix || {};

  // 1) ใช้ path/ลิงก์ที่บันทึกในชีตก่อน (แม่นที่สุด และได้รูปล่าสุดเมื่อเปลี่ยนรูป)
  let fileId = fileIdFromPath_(rawPath, { full: fileIdMap, prefix: prefixMap });

  // 2) ถ้าไม่เจอ ค่อยหาไฟล์ที่ชื่อขึ้นต้นด้วย ID
  if (!fileId && id !== null && id !== undefined) {
    const cleanId = String(id).trim().toLowerCase();
    if (cleanId && prefixMap[cleanId]) fileId = prefixMap[cleanId];
  }

  if (!fileId && rawPath && !extractDriveId_(rawPath)) markMiss_(map);
  return fileId ? ('https://lh3.googleusercontent.com/d/' + fileId) : '';
}

function getAnimalPhotosMap_() {
  const ss = ss_();
  const sh = ss.getSheetByName(CONFIG.SHEETS.PHOTOS);
  const map = {};
  if (!sh) return map;
  const lastRow = sh.getLastRow();
  if (lastRow < 2) return map;
  
  const values = sh.getRange(2, 1, lastRow - 1, 3).getValues();
  const fileMap = getAnimalPhotosFileMap_();

  values.forEach(r => {
    const animalId = toText_(r[1]).toLowerCase();
    const rawPhotoPath = toText_(r[2]);
    if (animalId && rawPhotoPath) {
      const fileId = fileIdFromPath_(rawPhotoPath, fileMap);
      if (!fileId) markMiss_(fileMap);
      if (fileId) {
        const url = 'https://lh3.googleusercontent.com/d/' + fileId;
        if (!map[animalId]) map[animalId] = [];
        map[animalId].push(url);
      }
    }
  });
  return map;
}

// คอลัมน์รูปจุดวางของใน PetCareLog (A=0): H, O เป็น PlacementPhoto เดิม, AA/AB เพิ่มใหม่ท้ายตาราง
const CARE_PHOTO_COLS_ = { food: 7, litter: 14, water: 26, trash: 27 };
const CARE_PHOTO_HEADERS_ = { 26: 'WaterPhoto', 27: 'TrashBinPhoto' };
const CARE_WIDTH_ = 28;

function ensureCareColumns_(sh) {
  if (sh.getMaxColumns() < CARE_WIDTH_) sh.insertColumnsAfter(sh.getMaxColumns(), CARE_WIDTH_ - sh.getMaxColumns());
  Object.keys(CARE_PHOTO_HEADERS_).forEach(i => {
    const cell = sh.getRange(1, Number(i) + 1);
    if (!toText_(cell.getValue())) cell.setValue(CARE_PHOTO_HEADERS_[i]);
  });
}

function getCareLogFullMap_() {
  const ss = ss_();
  const sh = ss.getSheetByName(CONFIG.SHEETS.CARE_LOG);
  const map = {};
  if (!sh) return map;
  const lastRow = sh.getLastRow();
  if (lastRow < 2) return map;
  const values = sh.getRange(2, 1, lastRow - 1, CARE_WIDTH_).getValues();
  const photoMap = getCarePhotosFileMap_();
  const photoUrl = (raw) => {
    const t = toText_(raw);
    if (!t) return '';
    const id = fileIdFromPath_(t, photoMap);
    if (!id) { markMiss_(photoMap); return ''; }
    return 'https://lh3.googleusercontent.com/d/' + id;
  };
  values.forEach(r => {
    const animalId = toText_(r[1]).toLowerCase();
    if (animalId && !map[animalId]) { // ใช้แถวแรกของสัตว์ตัวนั้น (แถวเดียวกับที่บันทึกตอนแก้ไข)
      map[animalId] = {
        logId: toText_(r[0]),
        addressUnit: toText_(r[2]),
        visitDates: toText_(r[3]),
        timeOfDay: toText_(r[4]),
        wetFood: toText_(r[5]),
        wetFoodBrand: toText_(r[6]),
        dryFood: toText_(r[8]),
        water: toText_(r[9]),
        treat: toText_(r[10]),
        avoidFood: toText_(r[11]),
        foodTrashBin: toText_(r[12]),
        litterLocation: toText_(r[13]),
        litterTrashBin: toText_(r[15]),
        cleaningSupply: toText_(r[16]),
        medication: toText_(r[17]) || toText_(r[25]),
        vetEmergency: toText_(r[18]),
        keyReturn: toText_(r[19]),
        doorBalconyWindow: toText_(r[20]),
        hidingPlace: toText_(r[21]),
        specialInstruction: toText_(r[22]),
        notes: toText_(r[23]),
        photos: {
          food: photoUrl(r[CARE_PHOTO_COLS_.food]),
          water: photoUrl(r[CARE_PHOTO_COLS_.water]),
          trash: photoUrl(r[CARE_PHOTO_COLS_.trash]),
          litter: photoUrl(r[CARE_PHOTO_COLS_.litter])
        }
      };
    }
  });
  return map;
}

function formatCareLogSummary(c) {
  if (!c) return '';
  const logParts = [];
  if (c.timeOfDay) logParts.push('🕒 ช่วงเวลา: ' + c.timeOfDay);
  const wet = /^(true|false)$/i.test(c.wetFood || '') ? (/^true$/i.test(c.wetFood) ? '✓' : '') : c.wetFood;
  if (wet || c.wetFoodBrand) logParts.push('🥫 อาหารเปียก: ' + [wet, c.wetFoodBrand].filter(Boolean).join(' '));
  if (c.dryFood) logParts.push('🥣 อาหารแห้ง: ' + c.dryFood);
  if (c.water) logParts.push('💧 น้ำ: ' + c.water);
  if (c.treat) logParts.push('🍖 ขนม: ' + c.treat);
  if (c.avoidFood) logParts.push('⛔ ห้ามกิน: ' + c.avoidFood);
  if (c.litterLocation) logParts.push('🧹 กระบะทราย: ' + c.litterLocation);
  if (c.medication) logParts.push('💊 ยา: ' + c.medication);
  if (c.keyReturn) logParts.push('🔑 คืนกุญแจ: ' + c.keyReturn);
  if (c.doorBalconyWindow) logParts.push('🚪 ประตู/ระเบียง/หน้าต่าง: ' + c.doorBalconyWindow);
  if (c.hidingPlace) logParts.push('🙈 ที่ซ่อน: ' + c.hidingPlace);
  if (c.vetEmergency) logParts.push('🏥 สัตวแพทย์/ฉุกเฉิน: ' + c.vetEmergency);
  if (c.specialInstruction) logParts.push('⚠️ คำสั่งพิเศษ: ' + c.specialInstruction);
  if (c.notes) logParts.push('📝 โน้ต: ' + c.notes);
  return logParts.join('\n');
}

function getJobNetTotal_(r) {
  const price = toNumber_(r[6]);
  const tip = toNumber_(r[7]);
  const pickup = toNumber_(r[8]);
  const cost = toNumber_(r[9]);
  const actualCost = cost > 0 ? -cost : cost;
  return price + tip + pickup + actualCost;
}

// === Pet Sitter Data API ===
function getPetSitterData(force) {
  if (force) cacheRemove_(['photos']); // ปุ่มรีเฟรช: ดึงรูปเพิ่มเติมใหม่ด้วย (เผื่อเพิ่มรูปผ่าน AppSheet)
  return cached_('pets', force, () => withFreshMapOnMiss_(['fm_cover', 'fm_care'], getPetSitterData_));
}

function getPetSitterData_() {
  const ss = ss_();
  let sh = ss.getSheetByName(CONFIG.SHEETS.PETS) || ss.getSheetByName('Animals');
  if (!sh) return [];
  const lastRow = sh.getLastRow();
  if (lastRow < 2) return [];
  const values = sh.getRange(2, 1, lastRow - 1, 8).getValues();
  
  const fileMap = getAnimalsLoverFileMap_();
  const petStats = getPetStatsFromJobs_();
  const careLogMap = getCareLogFullMap_();
  const out = [];

  values.forEach((r, idx) => {
    const id = toText_(r[0]) || ('pet-' + (idx + 2));
    const name = toText_(r[1]);
    if (!name && !toText_(r[0])) return;

    const category = toText_(r[2]); // ว่างได้ (หน้าเว็บแสดง "Pet" แทน) — ไม่เติมค่าให้ เพื่อไม่ให้บันทึกกลับลงชีตตอนแก้ไข
    let image = resolveCoverPhotoUrl_(toText_(r[3]), fileMap, id);

    const owner = toText_(r[4]);
    const location = toText_(r[5]);
    const room = toText_(r[6]);
    const sheetNote = toText_(r[7]); // Note ใน Animals Lover (มักเป็นรหัส buzzer / lockbox) แสดงแยกเสมอ

    const careDetail = careLogMap[id.toLowerCase()] || {};
    const stat = petStats[id.toLowerCase()] || NO_STATS_();

    out.push({
      id: id, row: idx + 2, name: name, category: category, serviceTypes: stat.serviceTypes,
      totalRevenue: stat.totalRevenue, newestJobDate: stat.newestJobDate, newestJobPrice: stat.newestJobPrice,
      sortDateKey: stat.sortDateKey, byType: stat.byType, image: image, owner: owner, location: location, room: room,
      // note: หน้าเว็บเวอร์ชันเก่าอ่านแค่ช่องนี้ จึงยังใช้ Note ของ Animals Lover แทนเมื่อไม่มีบันทึกการดูแล
      sheetNote: sheetNote, note: formatCareLogSummary(careDetail) || sheetNote, careDetail: careDetail
    });
  });

  sortPets_(out);
  return out;
}

// งานล่าสุดก่อน; วันเท่ากันเรียงตามแถวในชีต (ให้ผลเหมือนกันทั้งตอนโหลดใหม่และตอนอัปเดตแคช)
function sortPets_(list) {
  const key = p => p.sortDateKey || '1970-01-01';
  list.sort((a, b) => (key(a) < key(b) ? 1 : key(a) > key(b) ? -1 : (a.row || 0) - (b.row || 0)));
}

function getPetStatsFromJobs_() {
  return petStatsFrom_(readJobs_(ss_().getSheetByName(CONFIG.SHEETS.JOBS)));
}

const NO_STATS_ = () => ({ totalRevenue: 0, serviceTypes: [], newestJobDate: '', newestJobPrice: 0, sortDateKey: '1970-01-01', byType: {} });

function petStatsFrom_(values) {
  const map = {};
  values.forEach(r => {
    const animalId = toText_(r[1]).toLowerCase();
    const serviceType = toText_(r[2]);
    const startDate = fmtDate_(r[4]);
    const endDate = fmtDate_(r[5]);
    const netTotal = getJobNetTotal_(r);

    if (animalId) {
      if (!map[animalId]) {
        map[animalId] = NO_STATS_();
      }
      map[animalId].totalRevenue += netTotal;
      if (serviceType && !map[animalId].serviceTypes.includes(serviceType)) map[animalId].serviceTypes.push(serviceType);
      
      const dateStr = startDate ? (startDate + (endDate && endDate !== startDate ? ' ถึง ' + endDate : '')) : '';
      
      if (startDate && startDate >= map[animalId].sortDateKey) {
        map[animalId].sortDateKey = startDate;
        map[animalId].newestJobDate = dateStr;
        map[animalId].newestJobPrice = netTotal;
      }

      let typeKey = 'other';
      const stLower = serviceType.toLowerCase();
      if (stLower.includes('drop')) typeKey = 'dropin';
      else if (stLower.includes('board')) typeKey = 'boarding';
      else if (stLower.includes('walk')) typeKey = 'walking';

      if (!map[animalId].byType[typeKey]) {
        map[animalId].byType[typeKey] = { newestJobDate: '', newestJobPrice: 0, sortDateKey: '1970-01-01' };
      }

      if (startDate && startDate >= map[animalId].byType[typeKey].sortDateKey) {
        map[animalId].byType[typeKey].sortDateKey = startDate;
        map[animalId].byType[typeKey].newestJobDate = dateStr;
        map[animalId].byType[typeKey].newestJobPrice = netTotal;
      }
    }
  });
  return map;
}

function updateAnimal(data) {
  if (!data || !data.id) throw new Error('ไม่พบ ID สัตว์เลี้ยง');
  return withLock_(() => {
    const ss = ss_();
    const sh = ss.getSheetByName(CONFIG.SHEETS.PETS) || ss.getSheetByName('Animals');
    const row = findRowById_(sh, data.id, 1);
    if (!row) throw new Error('ไม่พบสัตว์เลี้ยง ID: ' + data.id + ' ในชีต');
    sh.getRange(row, 2, 1, 1).setValue(data.name || '');
    sh.getRange(row, 3, 1, 1).setValue(data.category || '');
    sh.getRange(row, 5, 1, 3).setValues([[data.owner || '', data.location || '', data.room || '']]);
    if (data.note !== undefined) sh.getRange(row, 8).setValue(data.note || ''); // ส่งมาเฉพาะเมื่อหน้าเว็บรู้ค่าเดิมแล้ว
    if (data.image && data.image.base64) {
      const fileName = data.id + '.Picture.' + Date.now() + '.' + fileExt_(data.image.fileName, data.image.mimeType);
      const file = saveImageToFolder_(data.image, CONFIG.ANIMALS_LOVER_FOLDER_ID, fileName);
      addToFolderMap_('fm_cover', file);
      sh.getRange(row, 4).setValue('Animals Lover_Images/' + file.getName());
    }
    savePetCareLog_(data);
    SpreadsheetApp.flush();
    invalidate_(['pets', 'rooms']);
    return { ok: true, pets: getPetSitterData() };
  });
}

// บันทึก PetCareLog เฉพาะคอลัมน์ที่ฟอร์มแก้ได้ คอลัมน์อื่น (PlacementPhoto, FoodTrashBin ฯลฯ) คงค่าเดิมไว้
function savePetCareLog_(data) {
  const ss = ss_();
  let sh = ss.getSheetByName(CONFIG.SHEETS.CARE_LOG);
  if (!sh) sh = ss.insertSheet(CONFIG.SHEETS.CARE_LOG);
  ensureCareColumns_(sh);
  const WIDTH = CARE_WIDTH_;
  const c = data.careDetail || {};
  const foundRow = findRowById_(sh, data.id, 2);

  let row = new Array(WIDTH).fill('');
  if (foundRow) row = sh.getRange(foundRow, 1, 1, WIDTH).getValues()[0];

  // index ตามหัวคอลัมน์ในชีต PetCareLog (A=0)
  // เขียนเฉพาะเมื่อค่าเปลี่ยนจริง (คง type เดิม เช่น checkbox TRUE/FALSE หรือวันที่)
  const set = (i, v) => {
    if (v === undefined) return;
    if (toText_(row[i]).toLowerCase() === String(v).trim().toLowerCase()) return;
    const cur = row[i];
    if (typeof cur === 'boolean' && /^(true|false)$/i.test(String(v).trim())) row[i] = /^true$/i.test(String(v).trim());
    else row[i] = v;
  };
  row[0] = toText_(row[0]) || c.logId || newId_(sh);
  row[1] = data.id;
  set(2, c.addressUnit);             // Address / unit (ช่องของ PetCareLog เอง ไม่ใช่เลขห้องใน Animals Lover)
  if (!foundRow && !toText_(row[2])) row[2] = data.room || '';
  set(3, c.visitDates);              // Visit date(s)
  set(4, c.timeOfDay);               // Time of the day
  set(5, c.wetFood);                 // Wet food
  set(6, c.wetFoodBrand);            // Brand/flavour/amount/location
  set(8, c.dryFood);                 // Dry food
  set(9, c.water);                   // Water (location + refill)
  set(10, c.treat);                  // Treat
  set(11, c.avoidFood);              // Avoid food?
  set(13, c.litterLocation);         // Litter (location)
  set(15, c.litterTrashBin);         // LitterTrashBin
  set(16, c.cleaningSupply);         // Cleaning Supply
  set(17, c.medication);             // Medication
  set(18, c.vetEmergency);           // Vet / Emergency
  set(19, c.keyReturn);              // Key Return
  set(20, c.doorBalconyWindow);      // Door / Balcony / Window
  set(21, c.hidingPlace);            // Hiding place
  set(22, c.specialInstruction);     // Special Instruction
  set(23, c.notes);                  // Notes
  if (c.water !== undefined && toText_(row[24])) row[24] = c.water;           // Water (คอลัมน์ซ้ำ)
  if (c.medication !== undefined && toText_(row[25])) row[25] = c.medication; // Medication (คอลัมน์ซ้ำ)

  // รูปจุดวางของ: อัปโหลดรูปใหม่ หรือลบรูปออก (path แบบเดียวกับ AppSheet: PetCareLog_Images/<LogID>.PlacementPhoto.<เวลา>.jpg)
  const photos = data.carePhotos || {};
  const removes = data.carePhotoRemove || {};
  Object.keys(CARE_PHOTO_COLS_).forEach(k => {
    const col = CARE_PHOTO_COLS_[k];
    const img = photos[k];
    if (img && img.base64) {
      const name = toText_(row[0]) + '.PlacementPhoto_' + k + '.' + Date.now() + '.' + fileExt_(img.fileName, img.mimeType);
      const file = saveImageToFolder_(img, CONFIG.CARE_PHOTOS_FOLDER_ID, name);
      addToFolderMap_('fm_care', file);
      row[col] = 'PetCareLog_Images/' + file.getName();
    } else if (removes[k]) {
      row[col] = '';
    }
  });

  if (foundRow) sh.getRange(foundRow, 1, 1, WIDTH).setValues([row]);
  else sh.appendRow(row);
}

function addAnimal(data) {
  if (!data || !data.name) throw new Error('กรุณากรอกชื่อสัตว์เลี้ยง');
  return withLock_(() => {
    const ss = ss_();
    const sh = ss.getSheetByName(CONFIG.SHEETS.PETS) || ss.getSheetByName('Animals');
    const id = newId_(sh);
    let imagePath = '';
    if (data.image && data.image.base64) {
      const fileName = id + '.Picture.' + Date.now() + '.' + fileExt_(data.image.fileName, data.image.mimeType);
      const file = saveImageToFolder_(data.image, CONFIG.ANIMALS_LOVER_FOLDER_ID, fileName);
      addToFolderMap_('fm_cover', file);
      imagePath = 'Animals Lover_Images/' + file.getName();
    }
    sh.appendRow([id, data.name, data.category || 'Cat', imagePath, data.owner || '', data.location || '', data.room || '', data.note || '']);
    data.id = id;
    savePetCareLog_(data);
    SpreadsheetApp.flush();
    invalidate_(['pets', 'rooms']);
    return { ok: true, pets: getPetSitterData() };
  });
}

function getPetExtraPhotos(petId) {
  const animalPhotosMap = cached_('photos', false, () => withFreshMapOnMiss_('fm_extra', getAnimalPhotosMap_));
  if (!petId) return [];
  return animalPhotosMap[String(petId).toLowerCase()] || [];
}

function uploadExtraPhoto(data) {
  if (!data || !data.petId || !data.image || !data.image.base64) throw new Error('ข้อมูลไม่ครบถ้วน');
  withLock_(() => {
    const ss = ss_();
    let sh = ss.getSheetByName(CONFIG.SHEETS.PHOTOS);
    if (!sh) { sh = ss.insertSheet(CONFIG.SHEETS.PHOTOS); sh.appendRow(['PhotoID', 'AnimalID', 'Photo']); }
    // photoId มาจากหน้าเว็บ: ถ้าส่งซ้ำ (ลองใหม่หลังเน็ตหลุด) จะไม่บันทึกรูปซ้ำ
    const clientId = String(data.photoId || '').toLowerCase().replace(/[^0-9a-f]/g, '').substring(0, 8);
    if (clientId.length === 8 && findRowById_(sh, clientId, 1)) return;
    const photoId = clientId.length === 8 ? clientId : newId_(sh);
    const photoName = photoId + '.Photo.' + Date.now() + '.' + fileExt_(data.image.fileName, data.image.mimeType);
    const file = saveImageToFolder_(data.image, CONFIG.ANIMAL_PHOTOS_FOLDER_ID, photoName);
    addToFolderMap_('fm_extra', file);
    sh.appendRow([photoId, data.petId, 'AnimalPhotos_Images/' + photoName]);
    SpreadsheetApp.flush();
    invalidate_(['photos']);
  });
  return { ok: true, photos: getPetExtraPhotos(data.petId) };
}

// ลบรูปเพิ่มเติม: ลบแถวใน AnimalPhotos และย้ายไฟล์ใน Drive ไปถังขยะ (กู้คืนได้ใน 30 วัน)
function deleteExtraPhoto(petId, url) {
  const fileId = extractDriveId_(url);
  if (!petId || !fileId) throw new Error('ข้อมูลไม่ครบถ้วน');
  withLock_(() => {
    const sh = ss_().getSheetByName(CONFIG.SHEETS.PHOTOS);
    const lastRow = sh ? sh.getLastRow() : 0;
    const values = lastRow >= 2 ? sh.getRange(2, 1, lastRow - 1, 3).getValues() : [];
    const fileMap = getAnimalPhotosFileMap_();
    let found = 0;
    for (let i = 0; i < values.length; i++) {
      if (fileIdFromPath_(toText_(values[i][2]), fileMap) !== fileId) continue;
      if (toText_(values[i][1]).toLowerCase() !== String(petId).toLowerCase()) throw new Error('รูปนี้เป็นของสัตว์ตัวอื่น');
      found = i + 2;
      break;
    }
    if (!found) throw new Error('ไม่พบรูปนี้ในชีต AnimalPhotos');
    sh.deleteRow(found);
    try { DriveApp.getFileById(fileId).setTrashed(true); } catch (e) {}
    SpreadsheetApp.flush();
    invalidate_(['photos']);
  });
  return { ok: true, photos: getPetExtraPhotos(petId) };
}

// อ่านชีต Jobs ครั้งเดียว (คอลัมน์ A–O) ให้ทุกส่วนใช้ร่วมกัน — แถวสั้นเติม '' จนครบ 15 ช่อง
const JOB_WIDTH_ = 15;
function readJobs_(sh) {
  if (!sh || sh.getLastRow() < 2) return [];
  const w = Math.min(JOB_WIDTH_, sh.getMaxColumns());
  return sh.getRange(2, 1, sh.getLastRow() - 1, w).getValues().map(r => { while (r.length < JOB_WIDTH_) r.push(''); return r; });
}

function getPetJobs(petId) {
  return petJobsFrom_(readJobs_(ss_().getSheetByName(CONFIG.SHEETS.JOBS)), petId);
}

function petJobsFrom_(values, petId) {
  const out = [];
  values.forEach((r, idx) => {
    if (petId && toText_(r[1]).toLowerCase() === String(petId).toLowerCase()) {
      out.push({
        jobId: toText_(r[0]) || ('job-' + (idx + 2)),
        petId: toText_(r[1]),
        type: toText_(r[2]) || 'Dropin Visit',
        sessions: toNumber_(r[3]),
        startDate: fmtDate_(r[4]),
        endDate: fmtDate_(r[5]),
        price: toNumber_(r[6]),
        tip: toNumber_(r[7]),
        pickupPrice: toNumber_(r[8]),
        cost: toNumber_(r[9]),
        source: toText_(r[10]),
        note: toText_(r[11]),
        room: toText_(r[12]),
        checkInTime: fmtTime_(r[13]),
        checkOutTime: fmtTime_(r[14]),
        netTotal: getJobNetTotal_(r)
      });
    }
  });
  out.sort((a, b) => (b.startDate || '1970-01-01').localeCompare(a.startDate || '1970-01-01'));
  return out;
}

// จำนวนวันนับรวมวันแรกและวันสุดท้าย (เหมือนคอลัมน์ Sessions ของข้อมูลเดิม เช่น 26 ก.พ.–9 มี.ค. = 12)
function inclusiveDays_(start, end) {
  const a = parseDate_(start), b = parseDate_(end) || a;
  if (!a) return 1;
  return Math.max(1, Math.round((b.getTime() - a.getTime()) / 86400000) + 1);
}

function saveJob(data) {
  if (!data || !data.petId) throw new Error('ข้อมูลสัตว์เลี้ยงไม่ครบถ้วน');
  if (!data.startDate) throw new Error('กรุณาเลือกวันเริ่มงาน');
  const endDate = data.endDate || data.startDate;
  if (endDate < data.startDate) throw new Error('วันสิ้นสุดต้องไม่ก่อนวันเริ่มงาน');
  const isBoarding = (data.serviceType || 'Dropin Visit') === 'Boarding';
  // ห้อง: ไม่ส่งมา (หน้าเว็บรุ่นเก่า) = ไม่แตะห้องเดิม, '' = ไม่ระบุห้อง
  const roomGiven = data.room !== undefined;
  const room = isBoarding && roomGiven ? toText_(data.room) : '';
  const inTime = room ? fmtTime_(data.checkInTime) : '', outTime = room ? fmtTime_(data.checkOutTime) : '';
  const out = withLock_(() => {
    const ss = ss_();
    let sh = ss.getSheetByName(CONFIG.SHEETS.JOBS);
    if (!sh) {
      sh = ss.insertSheet(CONFIG.SHEETS.JOBS);
      sh.appendRow(['JobID', 'AnimalID', 'ServiceType', 'Sessions', 'Date From', 'Date To', 'Price', 'Tip', 'Pick up Price', 'Cost', 'Source', 'Note']);
    }
    const jobs = readJobs_(sh);
    const type = data.serviceType || 'Dropin Visit';
    const price = toNumber_(data.price), tip = toNumber_(data.tip), pickup = toNumber_(data.pickupPrice), cost = toNumber_(data.cost);
    const sessions = toNumber_(data.sessions);
    // Job ใหม่มี newId จากหน้าเว็บ (8 ตัว hex): ถ้าเคยบันทึกแล้ว (ส่งซ้ำหลังเน็ตหลุด) ให้ถือเป็นการแก้แถวเดิม ไม่เพิ่มแถวซ้ำ
    const newId = data.jobId ? '' : String(data.newId || '').trim().toLowerCase();
    const appId = /^[0-9a-f]{8}$/.test(newId) ? newId : '';
    const findId = data.jobId ? String(data.jobId).trim() : appId;
    const idx = findId ? jobs.findIndex(r => sameName_(toText_(r[0]), findId)) : -1;
    const foundRow = idx >= 0 ? idx + 2 : 0;
    let stored = null;
    if (foundRow) {
      const cur = jobs[idx];
      // กันงานย้ายไปอยู่กับสัตว์ตัวอื่นโดยไม่ตั้งใจ (เช่นสลับหน้าต่างสัตว์เร็วๆ ระหว่างโหลด)
      const ownerId = toText_(cur[1]);
      if (ownerId && ownerId.toLowerCase() !== String(data.petId).toLowerCase()) {
        throw new Error('Job ' + findId + ' เป็นของสัตว์ตัวอื่น — ปิดหน้าต่างแล้วเปิดสัตว์ตัวนั้นใหม่');
      }
      stored = { room: toText_(cur[12]), startDate: fmtDate_(cur[4]), startTime: fmtTime_(cur[13]), endDate: fmtDate_(cur[5]), endTime: fmtTime_(cur[14]) };
    }
    let roomName = room;
    if (room) {
      roomName = checkRoomBooking_(ss, jobs, { jobId: foundRow ? findId : '', petId: data.petId, room: room,
        startDate: data.startDate, startTime: inTime, endDate: endDate, endTime: outTime }, stored);
    }
    let r;
    if (foundRow) {
      // ไม่แตะคอลัมน์ Source (K) ของเดิม; Sessions (D) แก้เฉพาะเมื่อส่งมา
      r = jobs[idx];
      sh.getRange(foundRow, 2, 1, 2).setValues([[data.petId, type]]);
      if (sessions) sh.getRange(foundRow, 4).setValue(sessions);
      sh.getRange(foundRow, 5, 1, 6).setValues([[data.startDate, endDate, price, tip, pickup, cost]]);
      if (data.note !== undefined) sh.getRange(foundRow, 12).setValue(data.note || '');
      r[1] = data.petId; r[2] = type; if (sessions) r[3] = sessions;
      r[4] = data.startDate; r[5] = endDate; r[6] = price; r[7] = tip; r[8] = pickup; r[9] = cost;
      if (data.note !== undefined) r[11] = data.note || '';
    } else {
      r = [appId || newIdFrom_(jobs), data.petId, type, sessions || inclusiveDays_(data.startDate, endDate),
        data.startDate, endDate, price, tip, pickup, cost, '', data.note || ''];
      sh.appendRow(r.slice());
      while (r.length < JOB_WIDTH_) r.push('');
      jobs.push(r);
    }
    const rowNum = foundRow || jobs.length + 1;
    let roomVals = null;
    if (isBoarding && roomGiven) roomVals = [roomName, inTime, outTime];
    else if (!isBoarding && stored && (stored.room || stored.startTime || stored.endTime)) roomVals = ['', '', ''];
    if (roomVals) { writeJobRoom_(sh, rowNum, roomVals); r[12] = roomVals[0]; r[13] = roomVals[1]; r[14] = roomVals[2]; }
    SpreadsheetApp.flush();
    return afterJobsChange_(jobs, data.petId);
  });
  return { ok: true, jobs: out.jobs, pets: out.pets || getPetSitterData(), roomData: out.roomData || getRooms() };
}

// ลบ Job (ต้องเป็นของสัตว์ตัวที่ส่งมา)
function deleteJob(jobId, petId) {
  if (!jobId || !petId) throw new Error('ข้อมูลไม่ครบถ้วน');
  const out = withLock_(() => {
    const sh = ss_().getSheetByName(CONFIG.SHEETS.JOBS);
    const jobs = readJobs_(sh);
    const idx = jobs.findIndex(r => sameName_(toText_(r[0]), String(jobId).trim()));
    if (idx < 0) throw new Error('ไม่พบ Job ID: ' + jobId);
    if (toText_(jobs[idx][1]).toLowerCase() !== String(petId).toLowerCase()) throw new Error('Job ' + jobId + ' เป็นของสัตว์ตัวอื่น');
    sh.deleteRow(idx + 2);
    jobs.splice(idx, 1);
    SpreadsheetApp.flush();
    return afterJobsChange_(jobs, petId);
  });
  return { ok: true, jobs: out.jobs, pets: out.pets || getPetSitterData(), roomData: out.roomData || getRooms() };
}

// หลังแก้ชีต Jobs: ใช้ข้อมูลที่อ่านไว้แล้วอัปเดตแคชรายชื่อสัตว์และตารางห้องทันที แทนการอ่านทุกชีตใหม่
// (แคชไหนไม่มีอยู่ ก็ลบทิ้ง แล้วให้โหลดใหม่ตามปกติ) — เรียกภายใน withLock_
function afterJobsChange_(jobs, petId) {
  invalidate_(['summary']);
  const pets = cacheGetJson_('pets');
  if (pets) {
    const stats = petStatsFrom_(jobs);
    pets.forEach(p => Object.assign(p, stats[String(p.id).toLowerCase()] || NO_STATS_()));
    sortPets_(pets);
    cachePutJson_('pets', pets, DATA_TTL_);
  } else invalidate_(['pets']);
  const rooms = pets ? cacheGetJson_('rooms') : null;
  if (rooms) {
    const info = {};
    pets.forEach(p => { info[String(p.id).toLowerCase()] = { name: p.name, owner: p.owner }; });
    rooms.bookings = bookingsFrom_(jobs, info);
    cachePutJson_('rooms', rooms, DATA_TTL_);
  } else invalidate_(['rooms']);
  return { jobs: petJobsFrom_(jobs, petId), pets: pets, roomData: rooms };
}

function newIdFrom_(rows) {
  const used = {};
  rows.forEach(r => { used[toText_(r[0]).toLowerCase()] = true; });
  let id;
  do { id = Utilities.getUuid().replace(/-/g, '').substring(0, 8); } while (used[id]);
  return id;
}

// ============================================================
//  ห้องรับ Boarding: การจองห้อง = Job Boarding ที่ระบุห้อง (ชีต Jobs คอลัมน์ M–O)
//  - ห้องหนึ่งรับได้ทีละบ้าน (สัตว์บ้านเดียวกัน = เจ้าของชื่อเดียวกัน อยู่ห้องเดียวกันได้)
//  - ปิดห้องเป็นช่วงวัน-เวลาได้ (ชีต RoomClosures) และปิดรับจองทั้งห้องได้ (คอลัมน์ Open ของชีต Rooms)
// ============================================================
const JOB_ROOM_COL_ = 13;  // M
const JOB_ROOM_HEADERS_ = ['Room', 'Check-in Time', 'Check-out Time'];
const DEFAULT_ROOMS_ = ['BR1', 'BR2', 'LV'];

function writeJobRoom_(sh, row, vals) {
  const need = JOB_ROOM_COL_ + 2;
  if (sh.getMaxColumns() < need) sh.insertColumnsAfter(sh.getMaxColumns(), need - sh.getMaxColumns());
  const head = sh.getRange(1, JOB_ROOM_COL_, 1, 3);
  if (!head.getValues()[0].some(v => toText_(v))) head.setValues([JOB_ROOM_HEADERS_]);
  // เก็บเป็นข้อความ ไม่ให้ Sheets แปลง "14:00" เป็นค่าเวลา
  sh.getRange(row, JOB_ROOM_COL_, 1, 3).setNumberFormat('@').setValues([vals]);
}

// ช่วงเวลาเป็นนาที (เทียบกันได้อย่างเดียว) — ไม่ใส่เวลา = เต็มวัน (เข้า 00:00 / ออก 24:00)
function stayRange_(startDate, startTime, endDate, endTime) {
  const a = parseDate_(startDate), b = parseDate_(endDate || startDate);
  if (!a || !b) return null;
  const mins = t => { const m = fmtTime_(t).match(/^(\d{2}):(\d{2})$/); return m ? parseInt(m[1], 10) * 60 + parseInt(m[2], 10) : null; };
  const day = d => Math.round(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 60000);
  const s = mins(startTime), e = mins(endTime);
  return { start: day(a) + (s === null ? 0 : s), end: day(b) + (e === null ? 1440 : e) };
}

function overlaps_(x, y) { return !!(x && y && x.start < y.end && y.start < x.end); }

function spanText_(x) {
  const f = (d, t) => { const p = fmtDate_(d).split('-'); return (p.length === 3 ? parseInt(p[2], 10) + '/' + parseInt(p[1], 10) : String(d)) + (t ? ' ' + t : ''); };
  return f(x.startDate, x.startTime) + ' – ' + f(x.endDate || x.startDate, x.endTime);
}

function petInfo_(ss) {
  const sh = ss.getSheetByName(CONFIG.SHEETS.PETS) || ss.getSheetByName('Animals');
  const map = {};
  if (!sh || sh.getLastRow() < 2) return map;
  sh.getRange(2, 1, sh.getLastRow() - 1, 5).getValues().forEach(r => {
    const id = toText_(r[0]);
    if (id) map[id.toLowerCase()] = { name: toText_(r[1]), owner: toText_(r[4]) };
  });
  return map;
}

// บ้านเดียวกัน = เจ้าของชื่อเดียวกัน (ไม่มีชื่อเจ้าของ = นับเป็นบ้านของสัตว์ตัวนั้น)
function householdKey_(pets, petId) {
  const id = String(petId || '').toLowerCase();
  const owner = ((pets[id] || {}).owner || '').trim().toLowerCase();
  return owner ? 'owner:' + owner : 'pet:' + id;
}

function petLabel_(pets, petId) {
  const p = pets[String(petId || '').toLowerCase()] || {};
  return (p.name || petId) + (p.owner ? ' (' + p.owner + ')' : '');
}

function readBoardingJobs_(values) {
  const out = [];
  values.forEach((r, i) => {
    if (toText_(r[2]).toLowerCase() !== 'boarding') return;
    const startDate = fmtDate_(r[4]);
    if (!startDate) return;
    out.push({ jobId: toText_(r[0]) || ('job-' + (i + 2)), petId: toText_(r[1]), room: toText_(r[12]),
      startDate: startDate, startTime: fmtTime_(r[13]), endDate: fmtDate_(r[5]) || startDate, endTime: fmtTime_(r[14]) });
  });
  return out;
}

function roomsSheet_(ss, create) {
  let sh = ss.getSheetByName(CONFIG.SHEETS.ROOMS);
  if (!sh && create) {
    sh = ss.insertSheet(CONFIG.SHEETS.ROOMS);
    sh.appendRow(['Room', 'Open', 'Note']);
    DEFAULT_ROOMS_.forEach(n => sh.appendRow([n, true, '']));
  }
  return sh;
}

function isOpen_(v) { return !(v === false || /^(false|no|closed|ปิด|0)$/i.test(String(v).trim())); }

function readRooms_(ss, sh) {
  sh = sh || roomsSheet_(ss, false);
  if (!sh || sh.getLastRow() < 2) return [];
  const out = [];
  sh.getRange(2, 1, sh.getLastRow() - 1, 3).getValues().forEach((r, i) => {
    const name = toText_(r[0]);
    if (name) out.push({ name: name, open: isOpen_(r[1]), note: toText_(r[2]), row: i + 2 });
  });
  return out;
}

function closuresSheet_(ss, create) {
  let sh = ss.getSheetByName(CONFIG.SHEETS.ROOM_CLOSURES);
  if (!sh && create) {
    sh = ss.insertSheet(CONFIG.SHEETS.ROOM_CLOSURES);
    sh.appendRow(['ClosureID', 'Room', 'Date From', 'Time From', 'Date To', 'Time To', 'Reason']);
  }
  return sh;
}

function readClosures_(ss, sh) {
  sh = sh || closuresSheet_(ss, false);
  if (!sh || sh.getLastRow() < 2) return [];
  const out = [];
  sh.getRange(2, 1, sh.getLastRow() - 1, 7).getValues().forEach((r, i) => {
    const startDate = fmtDate_(r[2]);
    if (!toText_(r[0]) || !startDate) return;
    out.push({ closureId: toText_(r[0]), room: toText_(r[1]), startDate: startDate, startTime: fmtTime_(r[3]),
      endDate: fmtDate_(r[4]) || startDate, endTime: fmtTime_(r[5]), reason: toText_(r[6]), row: i + 2 });
  });
  return out;
}

function sameName_(a, b) { return String(a || '').toLowerCase() === String(b || '').toLowerCase(); }

// ตรวจก่อนจองห้อง (เรียกภายใน withLock_) — คืนชื่อห้องตามที่ตั้งไว้ในชีต Rooms
function checkRoomBooking_(ss, jobs, b, stored) {
  const r = readRooms_(ss, roomsSheet_(ss, true)).find(x => sameName_(x.name, b.room));
  if (!r) throw new Error('ไม่พบห้อง ' + b.room + ' — เพิ่มห้องในหน้า "จัดการห้อง" ก่อน');
  const range = stayRange_(b.startDate, b.startTime, b.endDate, b.endTime);
  if (!range || range.end <= range.start) throw new Error('เวลาออกต้องหลังเวลาเข้า');
  // แก้แค่ราคา/โน้ตของการจองเดิม (ห้องและเวลาเหมือนเดิม) ไม่ต้องตรวจซ้ำ
  const unchanged = stored && sameName_(stored.room, r.name) && stored.startDate === b.startDate && stored.endDate === b.endDate &&
    stored.startTime === b.startTime && stored.endTime === b.endTime;
  if (unchanged) return r.name;
  if (!r.open) throw new Error('ห้อง ' + r.name + ' ปิดรับจองอยู่ — เปิดห้องก่อน หรือเลือกห้องอื่น');
  readClosures_(ss).forEach(c => {
    if (sameName_(c.room, r.name) && overlaps_(range, stayRange_(c.startDate, c.startTime, c.endDate, c.endTime))) {
      throw new Error('ห้อง ' + r.name + ' ปิด ' + spanText_(c) + (c.reason ? ' (' + c.reason + ')' : ''));
    }
  });
  const pets = petInfo_(ss);
  const mine = householdKey_(pets, b.petId);
  readBoardingJobs_(jobs).forEach(o => {
    if (!sameName_(o.room, r.name) || (b.jobId && sameName_(o.jobId, b.jobId))) return;
    if (householdKey_(pets, o.petId) === mine) return;
    if (overlaps_(range, stayRange_(o.startDate, o.startTime, o.endDate, o.endTime))) {
      throw new Error('ห้อง ' + r.name + ' ไม่ว่าง: ' + petLabel_(pets, o.petId) + ' ' + spanText_(o));
    }
  });
  return r.name;
}

function getRooms(force) {
  return cached_('rooms', force, getRoomsData_);
}

function getRoomsData_() {
  const ss = ss_();
  let sh = roomsSheet_(ss, false);
  if (!sh) sh = withLock_(() => roomsSheet_(ss, true));
  return {
    rooms: readRooms_(ss, sh).map(r => ({ name: r.name, open: r.open, note: r.note })),
    closures: readClosures_(ss).map(c => { delete c.row; return c; }),
    bookings: bookingsFrom_(readJobs_(ss.getSheetByName(CONFIG.SHEETS.JOBS)), petInfo_(ss))
  };
}

function bookingsFrom_(jobs, pets) {
  return readBoardingJobs_(jobs).map(b => {
    const p = pets[b.petId.toLowerCase()] || {};
    b.petName = p.name || b.petId;
    b.owner = p.owner || '';
    return b;
  });
}

// เพิ่มห้อง (isNew) หรือเปิด/ปิดรับจอง / แก้โน้ตของห้องเดิม
function saveRoom(data) {
  const name = toText_(data && data.name);
  if (!name) throw new Error('กรุณาใส่ชื่อห้อง');
  withLock_(() => {
    const ss = ss_();
    const sh = roomsSheet_(ss, true);
    const ex = readRooms_(ss, sh).find(r => sameName_(r.name, name));
    if (data.isNew) {
      if (ex) throw new Error('มีห้อง ' + ex.name + ' อยู่แล้ว');
      sh.appendRow([name, data.open !== false, toText_(data.note)]);
    } else {
      if (!ex) throw new Error('ไม่พบห้อง ' + name);
      if (data.open !== undefined) sh.getRange(ex.row, 2).setValue(!!data.open);
      if (data.note !== undefined) sh.getRange(ex.row, 3).setValue(toText_(data.note));
    }
    SpreadsheetApp.flush();
    invalidate_(['rooms']);
  });
  return { ok: true, roomData: getRooms() };
}

// ลบห้อง: ต้องไม่มีการจองที่ยังไม่จบ — การจองที่ผ่านมาแล้วยังเก็บชื่อห้องไว้ในชีต Jobs ตามเดิม
function deleteRoom(name) {
  const target = toText_(name);
  if (!target) throw new Error('ข้อมูลไม่ครบถ้วน');
  withLock_(() => {
    const ss = ss_();
    const sh = roomsSheet_(ss, true);
    const ex = readRooms_(ss, sh).find(r => sameName_(r.name, target));
    if (!ex) throw new Error('ไม่พบห้อง ' + target);
    const today = fmtDate_(new Date());
    const busy = readBoardingJobs_(readJobs_(ss.getSheetByName(CONFIG.SHEETS.JOBS))).filter(b => sameName_(b.room, ex.name) && b.endDate >= today);
    if (busy.length) {
      throw new Error('ห้อง ' + ex.name + ' ยังมีการจอง: ' + petLabel_(petInfo_(ss), busy[0].petId) + ' ' + spanText_(busy[0]) +
        (busy.length > 1 ? ' และอีก ' + (busy.length - 1) + ' รายการ' : '') + ' — ย้ายห้องหรือลบการจองก่อน');
    }
    sh.deleteRow(ex.row);
    const csh = closuresSheet_(ss, false);
    if (csh) {
      readClosures_(ss, csh).filter(c => sameName_(c.room, ex.name)).map(c => c.row)
        .sort((a, b) => b - a).forEach(r => csh.deleteRow(r));
    }
    SpreadsheetApp.flush();
    invalidate_(['rooms']);
  });
  return { ok: true, roomData: getRooms() };
}

// ปิดห้องเป็นช่วงวัน-เวลา (เพิ่มใหม่ หรือแก้ด้วย closureId) — ห้ามทับการจองที่มีอยู่
function saveRoomClosure(data) {
  if (!data || !toText_(data.room)) throw new Error('กรุณาเลือกห้อง');
  if (!data.startDate) throw new Error('กรุณาเลือกวันเริ่มปิดห้อง');
  const startDate = fmtDate_(data.startDate), endDate = fmtDate_(data.endDate) || startDate;
  const startTime = fmtTime_(data.startTime), endTime = fmtTime_(data.endTime);
  const range = stayRange_(startDate, startTime, endDate, endTime);
  if (!range || range.end <= range.start) throw new Error('เวลาสิ้นสุดต้องหลังเวลาเริ่ม');
  withLock_(() => {
    const ss = ss_();
    const r = readRooms_(ss, roomsSheet_(ss, true)).find(x => sameName_(x.name, data.room));
    if (!r) throw new Error('ไม่พบห้อง ' + data.room);
    const clash = readBoardingJobs_(readJobs_(ss.getSheetByName(CONFIG.SHEETS.JOBS)))
      .find(b => sameName_(b.room, r.name) && overlaps_(range, stayRange_(b.startDate, b.startTime, b.endDate, b.endTime)));
    if (clash) {
      throw new Error('ห้อง ' + r.name + ' มีการจองช่วงนี้: ' + petLabel_(petInfo_(ss), clash.petId) + ' ' + spanText_(clash) + ' — ย้ายห้องหรือแก้วันก่อน');
    }
    const sh = closuresSheet_(ss, true);
    let rowNum = data.closureId ? findRowById_(sh, data.closureId, 1) : 0;
    if (data.closureId && !rowNum) throw new Error('ไม่พบช่วงปิดห้องนี้ (อาจถูกลบไปแล้ว)');
    if (!rowNum) {
      sh.appendRow([newId_(sh), r.name, startDate, '', endDate, '', toText_(data.reason)]);
      rowNum = sh.getLastRow();
    } else {
      sh.getRange(rowNum, 2, 1, 2).setValues([[r.name, startDate]]);
      sh.getRange(rowNum, 5).setValue(endDate);
      sh.getRange(rowNum, 7).setValue(toText_(data.reason));
    }
    sh.getRange(rowNum, 4).setNumberFormat('@').setValue(startTime);
    sh.getRange(rowNum, 6).setNumberFormat('@').setValue(endTime);
    SpreadsheetApp.flush();
    invalidate_(['rooms']);
  });
  return { ok: true, roomData: getRooms() };
}

function deleteRoomClosure(closureId) {
  if (!closureId) throw new Error('ข้อมูลไม่ครบถ้วน');
  withLock_(() => {
    const sh = closuresSheet_(ss_(), false);
    const row = sh ? findRowById_(sh, closureId, 1) : 0;
    if (!row) throw new Error('ไม่พบช่วงปิดห้องนี้ (อาจถูกลบไปแล้ว)');
    sh.deleteRow(row);
    SpreadsheetApp.flush();
    invalidate_(['rooms']);
  });
  return { ok: true, roomData: getRooms() };
}

function getProducts(force) {
  return cached_('products', force, () => withFreshMapOnMiss_('fm_products', getProducts_));
}

function getProducts_() {
  const ss = ss_();
  const sh = ss.getSheetByName(CONFIG.SHEETS.PRODUCTS);
  if (!sh) return [];
  const lastRow = sh.getLastRow();
  if (lastRow < 2) return [];
  const values = sh.getRange(2, 1, lastRow - 1, 10).getValues();
  const fileMap = getProductsFileMap_();
  const out = [];
  values.forEach((r, idx) => {
    const id = toText_(r[0]) || ('row-' + (idx + 2));
    const name = toText_(r[1]);
    if (!name && !toText_(r[0])) return;
    const saleDate = fmtDate_(r[7]);
    const salePrice = toNumber_(r[8]);
    out.push({
      id: id, name: name, image: resolveCoverPhotoUrl_(toText_(r[2]), fileMap, id),
      startDate: fmtDate_(r[3]), cost: toNumber_(r[4]),
      postDate: fmtDate_(r[5]), postPrice: toNumber_(r[6]),
      saleDate: saleDate, salePrice: salePrice, note: toText_(r[9]),
      sold: !!saleDate || salePrice > 0
    });
  });
  return out.reverse();
}

function addProduct(data) {
  if (!data || !data.name) throw new Error('กรุณากรอกชื่อสินค้า');
  withLock_(() => {
    const sh = ss_().getSheetByName(CONFIG.SHEETS.PRODUCTS);
    const id = newId_(sh);
    const imagePath = (data.image && data.image.base64) ? uploadProductImage_(data.image, id) : '';
    const sold = !!data.sold;
    sh.appendRow([
      id, data.name, imagePath, data.startDate || '', toNumber_(data.cost), data.postDate || '', toNumber_(data.postPrice),
      sold ? (data.saleDate || fmtDate_(new Date())) : '', sold ? toNumber_(data.salePrice) : '', data.note || ''
    ]);
    SpreadsheetApp.flush();
    invalidate_(['products', 'summary']);
  });
  return { ok: true, products: getProducts() };
}

// แก้ไขสินค้าได้ทุกช่อง ทั้งที่ขายแล้วและยังไม่ขาย (ติ๊ก sold=false เพื่อยกเลิกสถานะขายแล้ว)
function updateProduct(data) {
  if (!data || !data.id) throw new Error('ไม่พบ ID สินค้า');
  if (!data.name) throw new Error('กรุณากรอกชื่อสินค้า');
  withLock_(() => {
    const sh = ss_().getSheetByName(CONFIG.SHEETS.PRODUCTS);
    const row = findRowById_(sh, data.id, 1);
    if (!row) throw new Error('ไม่พบสินค้า ID: ' + data.id + ' ในชีต');
    sh.getRange(row, 2).setValue(data.name);
    sh.getRange(row, 4, 1, 4).setValues([[data.startDate || '', toNumber_(data.cost), data.postDate || '', toNumber_(data.postPrice)]]);
    if (data.sold) sh.getRange(row, 8, 1, 2).setValues([[data.saleDate || fmtDate_(new Date()), toNumber_(data.salePrice)]]);
    else sh.getRange(row, 8, 1, 2).clearContent();
    sh.getRange(row, 10).setValue(data.note || '');
    if (data.image && data.image.base64) sh.getRange(row, 3).setValue(uploadProductImage_(data.image, data.id));
    SpreadsheetApp.flush();
    invalidate_(['products', 'summary']);
  });
  return { ok: true, products: getProducts() };
}

function markAsSold(id, salePrice, saleDate) {
  withLock_(() => {
    const sh = ss_().getSheetByName(CONFIG.SHEETS.PRODUCTS);
    const row = findRowById_(sh, id, 1);
    if (!row) throw new Error('ไม่พบสินค้า ID: ' + id);
    sh.getRange(row, 8, 1, 2).setValues([[saleDate || fmtDate_(new Date()), toNumber_(salePrice)]]);
    SpreadsheetApp.flush();
    invalidate_(['products', 'summary']);
  });
  return { ok: true, products: getProducts() };
}

function deleteProduct(id) {
  withLock_(() => {
    const sh = ss_().getSheetByName(CONFIG.SHEETS.PRODUCTS);
    const row = findRowById_(sh, id, 1);
    if (!row) throw new Error('ไม่พบสินค้า ID: ' + id);
    sh.deleteRow(row);
    SpreadsheetApp.flush();
    invalidate_(['products', 'summary']);
  });
  return { ok: true, products: getProducts() };
}

function getRevenueSummary(force) {
  return cached_('summary', force, () => getRevenueSummary_(force));
}

function getRevenueSummary_(force) {
  const products = getProducts(force);
  let totalProductProfit = 0, totalPetProfit = 0, totalCost = 0, soldCount = 0;
  const monthlyData = {};

  const ensureMonthKey = (m) => {
    if (!monthlyData[m]) monthlyData[m] = { Dropin: 0, Boarding: 0, Walking: 0, Selling: 0, PetSitterAll: 0, ProductProfit: 0, PetProfit: 0, PetBooked: 0, SoldCount: 0 };
  };
  // วันหลังวันนี้ = จองล่วงหน้า (ยังไม่ได้ทำ) ส่วนวันนี้และก่อนหน้า = ได้แล้ว
  const asOf = fmtDate_(new Date());
  const today = parseDate_(asOf);
  let totalPetBooked = 0;

  products.forEach(p => {
    if (p.sold) {
      soldCount++;
      const profit = p.salePrice - p.cost;
      totalProductProfit += profit;
      totalCost += p.cost;
      let monthKey = p.saleDate && p.saleDate.length >= 7 ? p.saleDate.substring(0, 7) : 'ไม่ระบุวันที่';
      ensureMonthKey(monthKey);
      monthlyData[monthKey].Selling += p.salePrice;
      monthlyData[monthKey].ProductProfit += profit;
      monthlyData[monthKey].SoldCount++;
    }
  });

  const ss = ss_();
  const jobsSh = ss.getSheetByName(CONFIG.SHEETS.JOBS);
  if (jobsSh) {
    const lastRow = jobsSh.getLastRow();
    if (lastRow >= 2) {
      const jobRows = jobsSh.getRange(2, 1, lastRow - 1, 10).getValues();
      jobRows.forEach(r => {
        const serviceType = toText_(r[2]).toLowerCase();
        const dStart = parseDate_(r[4]);
        const dEnd = parseDate_(r[5]) || dStart;
        const netTotal = getJobNetTotal_(r);

        if (netTotal !== 0 && dStart) {
          totalPetProfit += netTotal;
          const diffTime = Math.max(0, dEnd.getTime() - dStart.getTime());
          const totalDays = Math.max(1, Math.round(diffTime / (1000 * 3600 * 24)) + 1);
          const dailyRate = netTotal / totalDays;
          let curr = new Date(dStart.getTime());
          for (let day = 0; day < totalDays; day++) {
            const monthKey = curr.getFullYear() + '-' + String(curr.getMonth() + 1).padStart(2, '0');
            ensureMonthKey(monthKey);
            monthlyData[monthKey].PetSitterAll += dailyRate;
            monthlyData[monthKey].PetProfit += dailyRate;
            if (curr.getTime() > today.getTime()) {
              monthlyData[monthKey].PetBooked += dailyRate;
              totalPetBooked += dailyRate;
            }
            if (serviceType.includes('drop')) monthlyData[monthKey].Dropin += dailyRate;
            else if (serviceType.includes('board')) monthlyData[monthKey].Boarding += dailyRate;
            else if (serviceType.includes('walk')) monthlyData[monthKey].Walking += dailyRate;
            curr.setDate(curr.getDate() + 1);
          }
        }
      });
    }
  }

  return {
    asOf: asOf,
    totalPetProfit: totalPetProfit,
    totalPetEarned: totalPetProfit - totalPetBooked,
    totalPetBooked: totalPetBooked,
    totalProductProfit: totalProductProfit,
    netProfit: totalPetProfit + totalProductProfit,
    totalCost: totalCost,
    soldCount: soldCount,
    monthlyData: monthlyData
  };
}

function getPokerSheet_() {
  const ss = ss_();
  let sh = ss.getSheetByName(CONFIG.SHEETS.POKER);
  if (!sh) {
    sh = ss.insertSheet(CONFIG.SHEETS.POKER);
    sh.appendRow(['Date', 'Session ID', 'Player', 'Buyin', 'Chips Cashed', 'Loss / Gain', 'Payout (CAD)']);
  }
  return sh;
}

function getPokerData(force) {
  return cached_('poker', force, getPokerData_);
}

function getPokerData_() {
  const sh = getPokerSheet_();
  const lastRow = sh.getLastRow();
  const results = [];
  if (lastRow >= 2) {
    const values = sh.getRange(2, 1, lastRow - 1, 7).getValues();
    values.forEach(r => {
      const dt = fmtDate_(r[0]);
      const player = toText_(r[2]);
      if (dt && player) {
        const buyin = toNumber_(r[3]);
        const cashedOut = toNumber_(r[4]);
        const lossGainChips = cashedOut - buyin;
        results.push({
          date: dt, sessionId: toText_(r[1]) || '1', player: player,
          buyin: buyin, chipsCashedOut: cashedOut, lossGainChips: lossGainChips, payoutCAD: lossGainChips / CONFIG.CHIPS_PER_CAD
        });
      }
    });
  }
  return { results: results.reverse(), rake: getPokerRake_() };
}

function getPokerRakeSheet_() {
  const ss = ss_();
  let sh = ss.getSheetByName(CONFIG.SHEETS.POKER_RAKE);
  if (!sh) {
    sh = ss.insertSheet(CONFIG.SHEETS.POKER_RAKE);
    sh.appendRow(['Date', 'SessionID', 'HouseRakeChips', 'Notes']);
  }
  return sh;
}

// ค่าต๋ง (House) จากชีต Poker_HouseRake
function getPokerRake_() {
  const sh = getPokerRakeSheet_();
  const lastRow = sh.getLastRow();
  const out = [];
  if (lastRow < 2) return out;
  sh.getRange(2, 1, lastRow - 1, 4).getValues().forEach(r => {
    const dt = fmtDate_(r[0]);
    const chips = toNumber_(r[2]);
    if (dt && chips) out.push({ date: dt, sessionId: toText_(r[1]) || '1', chips: chips, cad: chips / CONFIG.CHIPS_PER_CAD, note: toText_(r[3]) });
  });
  return out.reverse();
}

function addPokerBatchResults(payload) {
  if (!payload || !payload.rows || !payload.rows.length) throw new Error('ไม่พบข้อมูลผู้เล่น');
  withLock_(() => {
    const sh = getPokerSheet_();
    const date = payload.date || fmtDate_(new Date());
    const sessionId = payload.sessionId || '1';
    const rows = [];
    payload.rows.forEach(row => {
      if (!row.player) return;
      const buyin = toNumber_(row.buyin);
      const cashedOut = toNumber_(row.cashedOut);
      const lossGain = cashedOut - buyin;
      rows.push([date, sessionId, String(row.player).trim(), buyin, cashedOut, lossGain, lossGain / CONFIG.CHIPS_PER_CAD]);
    });
    if (rows.length) sh.getRange(sh.getLastRow() + 1, 1, rows.length, 7).setValues(rows);
    const rake = toNumber_(payload.rakeChips);
    if (rake) getPokerRakeSheet_().appendRow([date, sessionId, rake, payload.rakeNote || '']);
    SpreadsheetApp.flush();
    invalidate_(['poker']);
  });
  return { ok: true, poker: getPokerData() };
}

// อัปโหลดรูปสินค้า ตั้งชื่อแบบเดิม "<ProductID>.Picture.<เวลา>.jpg" แล้วคืน path แบบเดียวกับข้อมูลเดิม
function uploadProductImage_(image, productId) {
  const fileName = productId + '.Picture.' + Date.now() + '.' + fileExt_(image.fileName, image.mimeType);
  const file = saveImageToFolder_(image, CONFIG.PRODUCTS_FOLDER_ID, fileName);
  return 'https://lh3.googleusercontent.com/d/' + file.getId();
}

// เผื่อโค้ดเก่าเรียกใช้
function uploadFileToDrive(base64Data, mimeType, fileName) {
  if (!base64Data) return '';
  return uploadProductImage_({ base64: base64Data, mimeType: mimeType, fileName: fileName }, String(Date.now()));
}

/**
 * ============================================================
 *  JSON API สำหรับหน้าเว็บบน GitHub Pages (thampofficial.github.io/VanBiz)
 *  หน้าเว็บส่ง POST { action, args, key } มาที่ลิงก์ /exec
 *  ต้องมีรหัส API_KEY ตรงกับที่ตั้งไว้ใน Script Properties (รัน setupApiKey ครั้งเดียว)
 * ============================================================
 */
const API_FUNCS_ = {
  getPetSitterData: getPetSitterData,
  updateAnimal: updateAnimal,
  addAnimal: addAnimal,
  getPetExtraPhotos: getPetExtraPhotos,
  uploadExtraPhoto: uploadExtraPhoto,
  getPetJobs: getPetJobs,
  saveJob: saveJob,
  deleteJob: deleteJob,
  deleteExtraPhoto: deleteExtraPhoto,
  getRooms: getRooms,
  saveRoom: saveRoom,
  deleteRoom: deleteRoom,
  saveRoomClosure: saveRoomClosure,
  deleteRoomClosure: deleteRoomClosure,
  getProducts: getProducts,
  addProduct: addProduct,
  updateProduct: updateProduct,
  markAsSold: markAsSold,
  deleteProduct: deleteProduct,
  getRevenueSummary: getRevenueSummary,
  getPokerData: getPokerData,
  addPokerBatchResults: addPokerBatchResults,
  ping: function() { return 'ok'; }
};

function doPost(e) {
  if (e && e.parameter && e.parameter.line !== undefined) return handleLineWebhook_(e);   // Tama Bot (LINE) — ดู Bot.gs
  let out;
  try {
    const req = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    const key = PropertiesService.getScriptProperties().getProperty('API_KEY');
    if (!key) throw new Error('ยังไม่ได้ตั้งรหัส API_KEY — เปิด Apps Script แล้วรันฟังก์ชัน setupApiKey');
    if (String(req.key || '') !== key) throw new Error('UNAUTHORIZED');
    const fn = API_FUNCS_[req.action];
    if (!fn) throw new Error('ไม่รู้จักคำสั่ง: ' + req.action);
    out = { ok: true, data: fn.apply(null, req.args || []) };
  } catch (err) {
    console.error('doPost error', err && err.stack ? err.stack : err);
    out = { ok: false, error: (err && err.message) ? err.message : String(err) };
  }
  return ContentService.createTextOutput(JSON.stringify(out)).setMimeType(ContentService.MimeType.JSON);
}

// เปลี่ยนรหัสเข้าใช้: รันใน Apps Script editor แล้วดูรหัสใหม่ใน Execution log (รหัสเก่าใช้ไม่ได้ทันที)
function rotateApiKey() {
  const key = Utilities.getUuid().replace(/-/g, '').substring(0, 12);
  PropertiesService.getScriptProperties().setProperty('API_KEY', key);
  Logger.log('รหัสเข้าใช้ VanBiz ใหม่ (API_KEY): ' + key);
  return key;
}

// รันครั้งเดียวใน Apps Script editor: สร้างรหัสเข้าใช้ แล้วดูรหัสใน Execution log
function setupApiKey() {
  const props = PropertiesService.getScriptProperties();
  let key = props.getProperty('API_KEY');
  if (!key) {
    key = Utilities.getUuid().replace(/-/g, '').substring(0, 12);
    props.setProperty('API_KEY', key);
  }
  Logger.log('รหัสเข้าใช้ VanBiz (API_KEY): ' + key);
  return key;
}

// ---------------------------------------------------------------------------
// ย่อรูปสินค้าเก่าใน Drive ให้เหลือ ~800px (กด Run ใน editor ได้เลย — ดูผลใน Execution log)
// - ย่อเฉพาะรูปที่ใหญ่กว่า 250 KB · ไฟล์ใหม่ใช้ชื่อเดิม ลิงก์ในชีตย้ายไปไฟล์ใหม่ · ตัวใหญ่ไปอยู่ถังขยะ (กู้ได้ 30 วัน)
// - ทำได้ราว 4 นาทีต่อครั้ง ถ้ายังไม่หมด กด Run ซ้ำ จะข้ามรูปที่ย่อแล้ว
// ---------------------------------------------------------------------------
function shrinkOldProductPhotos() {
  const started = Date.now(), LIMIT = 240000, MIN = 250 * 1024;
  const res = { shrunk: 0, skipped: 0, failed: 0, beforeKB: 0, afterKB: 0, done: true };
  const moved = {};   // old id -> new id
  const walk = folder => {
    const it = folder.getFiles();
    while (it.hasNext()) {
      if (Date.now() - started > LIMIT) { res.done = false; return; }
      const f = it.next();
      if (f.isTrashed && f.isTrashed()) continue;
      if (!/^image\//.test(f.getMimeType() || '') || f.getSize() < MIN) { res.skipped++; continue; }
      let small = null;
      try {
        const r = UrlFetchApp.fetch('https://drive.google.com/thumbnail?sz=w800&id=' + encodeURIComponent(f.getId()),
          { muteHttpExceptions: true, headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken() } });
        if (r.getResponseCode() === 200) small = r.getBlob();
      } catch (e) {}
      if (!small || !/^image\//.test(small.getContentType() || '') || small.getBytes().length >= f.getSize()) { res.failed++; continue; }
      const copy = folder.createFile(small.setName(f.getName()));
      try { copy.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW); } catch (e) {}
      DriveApp.getFileById(f.getId()).setTrashed(true);
      moved[f.getId()] = copy.getId();
      res.shrunk++;
      res.beforeKB += Math.round(f.getSize() / 1024);
      res.afterKB += Math.round(small.getBytes().length / 1024);
    }
    const subs = folder.getFolders();
    while (res.done && subs.hasNext()) walk(subs.next());
  };
  walk(DriveApp.getFolderById(CONFIG.PRODUCTS_FOLDER_ID));
  // ลิงก์ในชีตที่ชี้ไปไฟล์เก่า → ไฟล์ใหม่ (แบบชื่อไฟล์ไม่ต้องแก้ เพราะชื่อเดิม)
  if (res.shrunk) {
    withLock_(() => {
      const sh = ss_().getSheetByName(CONFIG.SHEETS.PRODUCTS);
      if (sh && sh.getLastRow() >= 2) {
        const rng = sh.getRange(2, 3, sh.getLastRow() - 1, 1);
        const vals = rng.getValues();
        let changed = false;
        vals.forEach(r => {
          const v = String(r[0] || '');
          Object.keys(moved).forEach(oldId => { if (v.indexOf(oldId) >= 0) { r[0] = v.split(oldId).join(moved[oldId]); changed = true; } });
        });
        if (changed) { rng.setValues(vals); SpreadsheetApp.flush(); }
      }
    });
    cacheRemove_(['fm_products']);
    invalidate_(['products']);
  }
  console.log('ย่อรูปแล้ว ' + res.shrunk + ' รูป: ' + res.beforeKB + ' KB → ' + res.afterKB + ' KB · ข้าม ' + res.skipped +
    ' · ย่อไม่ได้ ' + res.failed + (res.done ? ' · ครบทุกรูปแล้ว' : ' · ยังไม่หมด กด Run อีกครั้ง'));
  return res;
}
