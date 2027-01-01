/**
 * ============================================================
 *  Tama Bot (LINE) — อยู่ใน Apps Script เดียวกับ VanBiz
 *  ใช้ฟังก์ชันของ Code.gs ในการบันทึก (กฎห้องชน แคช รหัส ชื่อรูป เหมือนแอป)
 *
 *  ตั้งค่าใน Script Properties (Project Settings → Script properties) — ห้ามใส่ในโค้ด:
 *    LINE_CHANNEL_TOKEN   Channel access token ของ OA (LINE Developers → Messaging API)
 *    GEMINI_API_KEY       จาก Google AI Studio (ไม่ใส่ = ใช้คำสั่งพื้นฐานแทน AI)
 *    GEMINI_MODEL         (ไม่ใส่ก็ได้) ค่าเริ่มต้น gemini-2.5-flash
 *  รัน setupTamaBot() ใน editor ครั้งเดียว: สร้างรหัสลับของ webhook และรหัสลงทะเบียน แล้วดูใน Execution log
 *  Webhook URL ใน LINE Developers = <ลิงก์ /exec ของ VanBiz>?line=<LINE_WEBHOOK_SECRET>
 *
 *  ใช้ได้ทั้งแชท 1:1 และกลุ่ม: ทำตามเฉพาะคนที่ลงทะเบียน คนอื่นในกลุ่มบอทเงียบ · ในกลุ่มข้อความที่ไม่ใช่คำสั่งบอทเงียบ
 *  สถานะการคุยและ "ยกเลิกล่าสุด" เก็บต่อแชท (ในกลุ่ม ใครเปิดการ์ด อีกคนกดต่อได้)
 *
 *  ความเป็นส่วนตัว: Gemini ได้รับเฉพาะข้อความที่ผู้ใช้พิมพ์ (ตอนไม่ได้อยู่ในฟอร์ม) กับวันที่วันนี้ และรูปสินค้าที่ส่งมา (เพื่อเสนอชื่อ)
 *  ไม่ส่งข้อมูลจากชีต (ที่อยู่ รหัสประตู lockbox ข้อมูลดูแล) ให้ Gemini เลย
 *  ข้อมูลสัตว์ที่อาจเป็นความลับ (เพิ่ม/แก้สัตว์) รับผ่านฟอร์มทีละช่อง ข้อความในฟอร์มไม่ส่งให้ Gemini
 * ============================================================
 */
const BOT_ = { MAX_USERS: 2, STATE_TTL: 21600, MAX_CARDS: 10, MODEL: 'gemini-2.5-flash' };

const BOT_CARE_LABELS_ = {
  addressUnit: 'ที่อยู่ / ยูนิต', timeOfDay: 'ช่วงเวลา', visitDates: 'วันที่ไป', wetFood: 'อาหารเปียก', wetFoodBrand: 'ยี่ห้อ/ปริมาณ/ที่เก็บ',
  dryFood: 'อาหารเม็ด', water: 'น้ำ', treat: 'ขนม', avoidFood: 'อาหารที่ห้ามให้', litterLocation: 'กระบะทราย', litterTrashBin: 'ถังทิ้งทราย',
  cleaningSupply: 'อุปกรณ์ทำความสะอาด', medication: 'ยา', vetEmergency: 'สัตวแพทย์ / ฉุกเฉิน', keyReturn: 'คืนกุญแจ',
  doorBalconyWindow: 'ประตู / ระเบียง / หน้าต่าง', hidingPlace: 'ที่ซ่อน', specialInstruction: 'คำสั่งพิเศษ', notes: 'โน้ต'
};
const BOT_PET_FIELDS_ = { name: 'ชื่อ', category: 'ประเภท', owner: 'เจ้าของ', location: 'ที่อยู่', room: 'ห้อง / ยูนิต', note: 'โน้ต' };

// ---------- ตั้งค่า ----------
function setupTamaBot() {
  const p = PropertiesService.getScriptProperties();
  if (!p.getProperty('LINE_WEBHOOK_SECRET')) p.setProperty('LINE_WEBHOOK_SECRET', botRandom_(24));
  if (!p.getProperty('BOT_REGISTER_CODE')) p.setProperty('BOT_REGISTER_CODE', botRandom_(8));
  const users = botUsers_();
  Logger.log('Webhook: ต่อท้ายลิงก์ /exec ของ VanBiz ด้วย ?line=' + p.getProperty('LINE_WEBHOOK_SECRET'));
  Logger.log('รหัสลงทะเบียน: พิมพ์ในแชทบอท  ลงทะเบียน ' + p.getProperty('BOT_REGISTER_CODE'));
  Logger.log('ลงทะเบียนแล้ว ' + users.length + '/' + BOT_.MAX_USERS + ' คน: ' + users.map(u => u.name || u.id.slice(0, 6)).join(', '));
  Logger.log('LINE_CHANNEL_TOKEN: ' + (p.getProperty('LINE_CHANNEL_TOKEN') ? 'ใส่แล้ว' : 'ยังไม่ใส่') +
    ' · GEMINI_API_KEY: ' + (p.getProperty('GEMINI_API_KEY') ? 'ใส่แล้ว' : 'ยังไม่ใส่ (ใช้คำสั่งพื้นฐาน)'));
}

// ช่องว่าง/ขึ้นบรรทัดที่ติดมาตอนวาง token ทำให้ LINE ปฏิเสธ (401) — ตัดทิ้ง
function botLineToken_() { return String(PropertiesService.getScriptProperties().getProperty('LINE_CHANNEL_TOKEN') || '').replace(/\s+/g, ''); }

// ตรวจการตั้งค่ากับ LINE และ Gemini จริง (ไม่แสดงค่า token/key) — รันใน editor แล้วดู Execution log
function checkTamaBot() {
  const p = PropertiesService.getScriptProperties();
  const raw = String(p.getProperty('LINE_CHANNEL_TOKEN') || '');
  Logger.log('LINE token: ยาว ' + raw.length + ' ตัว' + (raw !== raw.trim() || /\s/.test(raw) ? ' (มีช่องว่าง/ขึ้นบรรทัดปน — บอทตัดให้แล้ว)' : '') +
    (raw.replace(/\s+/g, '').length < 100 ? ' ⚠️ สั้นเกินไป: Channel access token ปกติยาวราว 170 ตัว (Channel secret ยาว 32 ตัว — อาจวางผิดช่อง)' : ''));
  const call = (method, url, payload) => {
    const o = { method: method, muteHttpExceptions: true, headers: { Authorization: 'Bearer ' + botLineToken_() } };
    if (payload) { o.contentType = 'application/json'; o.payload = JSON.stringify(payload); }
    const r = UrlFetchApp.fetch(url, o);
    let body = {};
    try { body = JSON.parse(r.getContentText() || '{}'); } catch (e) {}
    return { code: r.getResponseCode(), body: body };
  };
  const info = call('get', 'https://api.line.me/v2/bot/info');
  Logger.log(info.code === 200 ? '✅ LINE token ใช้ได้: บอท "' + info.body.displayName + '" (' + info.body.basicId + ')' : '❌ LINE token ใช้ไม่ได้ (' + info.code + '): ' + (info.body.message || ''));
  if (info.code === 200) {
    const ep = call('get', 'https://api.line.me/v2/bot/channel/webhook/endpoint');
    const secret = p.getProperty('LINE_WEBHOOK_SECRET') || '';
    Logger.log('Webhook ใน LINE: ' + (ep.body.active ? 'เปิดใช้' : '❌ ปิดอยู่') + ' · ' + (String(ep.body.endpoint || '').indexOf('line=' + secret) !== -1 ? 'ลิงก์ถูกต้อง (มีรหัสลับ)' : '❌ ลิงก์ไม่ใช่ของบอทนี้'));
    const test = call('post', 'https://api.line.me/v2/bot/channel/webhook/test', {});
    Logger.log('ทดสอบส่ง webhook จาก LINE: ' + (test.body.success ? '✅ สำเร็จ' : 'ไม่สำเร็จ') + ' (status ' + test.body.statusCode + (test.body.reason ? ', ' + test.body.reason : '') + ') — Apps Script มักตอบ 302 ซึ่งยังใช้งานได้');
  }
  const key = String(p.getProperty('GEMINI_API_KEY') || '').trim();
  if (key) {
    const r = UrlFetchApp.fetch('https://generativelanguage.googleapis.com/v1beta/models?pageSize=1', { muteHttpExceptions: true, headers: { 'x-goog-api-key': key } });
    Logger.log(r.getResponseCode() === 200 ? '✅ Gemini key ใช้ได้' : '❌ Gemini key ใช้ไม่ได้ (' + r.getResponseCode() + ')');
  } else Logger.log('Gemini key: ยังไม่ใส่');
}

// ลองย่อรูปสินค้ารูปล่าสุดในโฟลเดอร์ (ไม่แก้/ไม่ลบอะไร) — ดูผลใน Execution log
function checkPhotoShrink() {
  const it = DriveApp.getFolderById(CONFIG.PRODUCTS_FOLDER_ID).getFiles();
  let f = null;
  while (it.hasNext()) { const x = it.next(); if (!f || x.getLastUpdated() > f.getLastUpdated()) f = x; }
  if (!f) return Logger.log('ไม่มีรูปในโฟลเดอร์');
  const r = UrlFetchApp.fetch('https://drive.google.com/thumbnail?sz=w800&id=' + f.getId(),
    { muteHttpExceptions: true, headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken() } });
  const small = r.getResponseCode() === 200 ? r.getBlob() : null;
  Logger.log(f.getName() + ': ' + Math.round(f.getSize() / 1024) + ' KB → ' +
    (small ? Math.round(small.getBytes().length / 1024) + ' KB (' + small.getContentType() + ')' : 'ย่อไม่ได้ (' + r.getResponseCode() + ')'));
}

// ล้างรายชื่อผู้ใช้ทั้งหมด แล้วสร้างรหัสลงทะเบียนใหม่ (ใช้เมื่อต้องการเปลี่ยนคนที่ใช้บอทได้)
function resetTamaBotUsers() {
  const p = PropertiesService.getScriptProperties();
  p.setProperty('BOT_USERS', '[]');
  p.setProperty('BOT_REGISTER_CODE', botRandom_(8));
  setupTamaBot();
}

function botRandom_(n) {
  let s = '';
  while (s.length < n) s += Utilities.getUuid().replace(/-/g, '');
  return s.substring(0, n);
}

// ---------- webhook (เรียกจาก doPost เมื่อลิงก์มี ?line=) ----------
function handleLineWebhook_(e) {
  const secret = PropertiesService.getScriptProperties().getProperty('LINE_WEBHOOK_SECRET');
  if (!secret || String(e.parameter.line) !== secret) { console.warn('line webhook: wrong secret'); return ContentService.createTextOutput('forbidden'); }
  let body = {};
  try { body = JSON.parse((e.postData && e.postData.contents) || '{}'); } catch (err) { return ContentService.createTextOutput('bad request'); }
  (body.events || []).forEach(ev => {
    try { botHandleEvent_(ev); }
    catch (err) {
      console.error('bot error', err && err.stack ? err.stack : err);
      if (ev.replyToken) botReply_(ev.replyToken, [botText_('ขอโทษครับ เกิดข้อผิดพลาด: ' + (err && err.message ? err.message : err))]);
    }
  });
  return ContentService.createTextOutput('ok');
}

function botHandleEvent_(ev) {
  const cache = CacheService.getScriptCache();
  if (ev.webhookEventId) {            // LINE อาจส่งซ้ำ: ทำแค่ครั้งเดียว
    if (cache.get('botev_' + ev.webhookEventId)) return;
    cache.put('botev_' + ev.webhookEventId, '1', 3600);
  }
  const src = ev.source || {};
  const isGroup = src.type === 'group' || src.type === 'room';
  if (!ev.replyToken || (!isGroup && src.type !== 'user')) return;
  if (isGroup && ev.type === 'join') return botReply_(ev.replyToken, [botHelp_()]);
  const uid = src.userId;
  const text = ev.type === 'message' && ev.message.type === 'text' ? String(ev.message.text || '').trim() : '';
  const isReg = botIsRegister_(text);
  // log สั้นๆ ไว้ไล่ปัญหา (ไม่เก็บข้อความ)
  console.log('line event ' + JSON.stringify({ type: ev.type, chat: src.type, sender: !!uid, msg: ev.message ? ev.message.type : '', known: !!(uid && botUser_(uid)), register: isReg }));
  if (!uid) {
    // LINE ไม่บอกว่าใครพิมพ์ (เช่น LINE บนคอม) = ไม่รู้ว่าเป็นเจ้าของไหม → ไม่ทำตาม แต่บอกวิธีแก้ถ้าเป็นคำสั่งลงทะเบียน
    if (isReg) botReply_(ev.replyToken, [botText_('LINE ไม่ได้บอกบอทว่าใครพิมพ์ข้อความนี้ (มักเกิดกับ LINE บนคอม) — พิมพ์ลงทะเบียนจาก LINE บนมือถือแทนครับ')]);
    return;
  }
  if (!botUser_(uid)) {
    // ในกลุ่ม: คนที่ไม่ได้ลงทะเบียนพิมพ์อะไร บอทเงียบ (ยกเว้นคำสั่งลงทะเบียน)
    if (isGroup && !isReg) return;
    return botReply_(ev.replyToken, botRegister_(uid, ev, src));
  }
  if (isReg) return botReply_(ev.replyToken, [botText_('ลงทะเบียนไว้แล้วครับ ✅ สั่งงานได้เลย (พิมพ์ "เมนู" เพื่อดูวิธีใช้)')]);
  // สถานะการคุยเก็บต่อแชท: ในกลุ่ม การ์ดที่ใครเปิด อีกคนกดบันทึกต่อได้
  const chat = src.groupId || src.roomId || uid;
  const st = botLoadState_(chat);
  st.isGroup = isGroup;
  let out = null;
  if (ev.type === 'postback') out = botPostback_(chat, st, botQuery_(ev.postback.data));
  else if (ev.type === 'message' && ev.message.type === 'text') out = botOnText_(chat, st, String(ev.message.text || '').trim());
  else if (ev.type === 'message' && ev.message.type === 'image') out = botOnImage_(chat, st, ev.message.id);
  else if (ev.type === 'follow') out = botHelp_();
  botSaveState_(chat, st);
  if (!out) return;
  botReply_(ev.replyToken, [].concat(out).slice(0, 5));
}

// ---------- ผู้ใช้ที่อนุญาต ----------
function botUsers_() {
  try { return JSON.parse(PropertiesService.getScriptProperties().getProperty('BOT_USERS') || '[]'); } catch (e) { return []; }
}
function botUser_(uid) { return botUsers_().find(u => u.id === uid) || null; }

function botRegister_(uid, ev, src) {
  const cache = CacheService.getScriptCache();
  const failKey = 'botfail_' + uid;
  const fails = Number(cache.get(failKey) || 0);
  const text = ev.type === 'message' && ev.message.type === 'text' ? String(ev.message.text || '').trim() : '';
  if (!botIsRegister_(text)) return [botText_('บอทนี้ใช้ได้เฉพาะเจ้าของร้านเท่านั้นครับ\nถ้าเป็นเจ้าของ พิมพ์: ลงทะเบียน ตามด้วยรหัส (รหัสอยู่ใน Apps Script → รัน setupTamaBot)')];
  if (fails >= 5) return [botText_('ลองผิดหลายครั้งเกินไป รอ 1 ชั่วโมงแล้วลองใหม่')];
  const p = PropertiesService.getScriptProperties();
  const code = String(p.getProperty('BOT_REGISTER_CODE') || '');
  return withLock_(() => {
    const users = botUsers_();
    // รหัสอยู่ตรงไหนของข้อความก็ได้ (มีช่องว่าง/ไม่มีช่องว่าง/ตัวพิมพ์ใหญ่)
    if (!code || botClean_(text).toLowerCase().indexOf(code.toLowerCase()) === -1) {
      cache.put(failKey, String(fails + 1), 3600);
      return [botText_('รหัสลงทะเบียนไม่ถูกต้อง — พิมพ์ "ลงทะเบียน" ตามด้วยรหัส 8 ตัวจาก setupTamaBot')];
    }
    if (users.length >= BOT_.MAX_USERS) return [botText_('บอทนี้มีผู้ใช้ครบ ' + BOT_.MAX_USERS + ' คนแล้ว')];
    const name = botProfileName_(uid, src);
    users.push({ id: uid, name: name });
    p.setProperty('BOT_USERS', JSON.stringify(users));
    return [botText_('ลงทะเบียนเรียบร้อย' + (name ? ' สวัสดีครับคุณ' + name : '') + ' 🐾'), botHelp_()];
  });
}

// ตัดตัวอักษรที่มองไม่เห็น (เช่น zero-width) ที่แป้นพิมพ์มือถือบางรุ่นแทรกมา
function botClean_(text) { return String(text || '').replace(/[\u200B-\u200D\uFEFF\u00A0]/g, ' ').trim(); }
function botIsRegister_(text) { return /ลงทะเบียน|register/i.test(botClean_(text)); }

function botProfileName_(uid, src) {
  try {
    const base = src && src.groupId ? 'https://api.line.me/v2/bot/group/' + encodeURIComponent(src.groupId) + '/member/'
      : src && src.roomId ? 'https://api.line.me/v2/bot/room/' + encodeURIComponent(src.roomId) + '/member/' : 'https://api.line.me/v2/bot/profile/';
    const res = botLineCall_('get', base + encodeURIComponent(uid));
    return res && res.displayName ? String(res.displayName) : '';
  } catch (e) { return ''; }
}

// ---------- สถานะการคุย (ต่อคน เก็บใน CacheService) ----------
function botLoadState_(uid) {
  try { return JSON.parse(CacheService.getScriptCache().get('botst_' + uid) || '{}'); } catch (e) { return {}; }
}
function botSaveState_(uid, st) { CacheService.getScriptCache().put('botst_' + uid, JSON.stringify(st), BOT_.STATE_TTL); }
function botClear_(st) { ['mode', 'intent', 'cands', 'pick', 'form', 'nonce', 'askField', 'photoFor', 'photoNames'].forEach(k => { delete st[k]; }); }
function botNewNonce_(st) { st.nonce = botRandom_(6); return st.nonce; }
function botSetUndo_(uid, u) { CacheService.getScriptCache().put('botundo_' + uid, JSON.stringify(u), BOT_.STATE_TTL); }
function botGetUndo_(uid) { try { return JSON.parse(CacheService.getScriptCache().get('botundo_' + uid) || 'null'); } catch (e) { return null; } }

// ---------- รับข้อความ ----------
function botOnText_(uid, st, text) {
  if (!text) return null;
  if (/^(ยกเลิกล่าสุด|ย้อนกลับ|undo)$/i.test(text)) return botUndo_(uid, st);
  if (/^(ยกเลิก|cancel|หยุด|พอแล้ว)$/i.test(text)) { const had = !!st.mode; botClear_(st); delete st.cleanup; delete st.photo; return had ? botText_('ยกเลิกแล้วครับ') : (st.isGroup ? null : botText_('ตอนนี้ไม่มีอะไรค้างอยู่ครับ')); }
  if (/^(help|ช่วยด้วย|ช่วย|เมนู|\?|วิธีใช้)$/i.test(text)) return botHelp_();

  // ระหว่างทำอะไรค้างอยู่: ข้อความเป็นคำตอบของขั้นนั้น (ไม่ส่งให้ Gemini)
  if (st.mode === 'confirm') {
    if (/^(ใช่|ok|โอเค|ตกลง|yes|y|บันทึก)$/i.test(text)) return botConfirm_(uid, st);
    if (/^(ไม่ใช่|ไม่|no|n)$/i.test(text)) return botNotThis_(st);
  }
  if (st.mode === 'pick') {
    if (/^(ไม่ใช่|ไม่มี|ไม่ใช่ทั้งหมด|ไม่|no)$/i.test(text)) return botAskQuery_(st);
    const n = parseInt(text, 10);
    if (n >= 1 && st.cands && n <= st.cands.length) return botPicked_(uid, st, st.cands[n - 1]);
  }
  if (st.mode === 'askQuery') {
    if (/^(เพิ่มใหม่|เพิ่มเป็นของใหม่)$/i.test(text)) return botAsNew_(st);
    st.intent.query = text;
    if (st.intent.intent === 'job_add' || st.intent.intent === 'pet_info' || st.intent.intent === 'pet_edit') st.intent.pet = text;
    return botRun_(uid, st, st.intent);
  }
  if (st.mode === 'askField') return botFieldAnswer_(uid, st, text);
  if (st.mode === 'askRoom') { st.intent.room = /^(ไม่ระบุ|ไม่มี|-)$/.test(text) ? '' : text; st.intent.roomAsked = true; return botJobAdd_(uid, st, st.intent); }
  if (st.mode === 'form') return botFormAnswer_(uid, st, text);
  if (st.mode === 'photoWhat') {
    delete st.photoNames;
    const cm = st.photoFor === 'edit' ? null : text.match(/^(.+?)\s+(?:ทุน|cost)\s*\$?\s*([\d.]+)\s*$/i);
    if (cm) { st.intent = { intent: 'product_add', name: cm[1].trim(), cost: Number(cm[2]) }; return botRun_(uid, st, st.intent); }
    st.intent = { intent: st.photoFor === 'edit' ? 'product_edit' : 'product_add', name: text, query: text, field: 'photo' };
    return botRun_(uid, st, st.intent);
  }

  const it = botParse_(text);
  botClear_(st);
  return botRun_(uid, st, it);
}

function botOnImage_(uid, st, messageId) {
  const blob = botLineContent_(messageId);
  const folder = DriveApp.getFolderById(CONFIG.PRODUCTS_FOLDER_ID);
  let file = folder.createFile(blob.setName('tama.' + Date.now() + '.jpg'));
  file = botShrinkPhoto_(folder, file, blob);
  try { file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW); } catch (e) {}
  if (st.mode === 'awaitPhoto') { st.photo = file.getId(); return botRun_(uid, st, st.intent); }
  botClear_(st);
  st.photo = file.getId();
  st.mode = 'photoWhat';
  // ให้ Gemini ดูรูปแล้วเสนอชื่อสินค้า (ดูไม่ออก/ล่ม = ให้พิมพ์ชื่อเองเหมือนเดิม)
  let names = [], why = '';
  try { names = botNamesFromPhoto_(blob); } catch (e) { why = String(e && e.message || e); console.error('photo names', why); }
  st.photoNames = names;
  const n = botNewNonce_(st);
  const btns = names.map((x, i) => [x, 'a=usename&i=' + i + '&n=' + n]).concat([['เปลี่ยนรูปของเดิม', 'a=photoedit&n=' + n]]);
  if (names.length) return botText_('ได้รูปแล้ว 📷 น่าจะเป็น "' + names[0] + '"\nกดชื่อที่ใช่ หรือพิมพ์ชื่อเองได้เลย (ใส่ทุนด้วยก็ได้ เช่น "โต๊ะไม้ ทุน 10")', btns);
  return botText_('ได้รูปแล้ว 📷 ' + (why ? '(AI ดูรูปไม่ได้: ' + why + ')' : 'AI ดูไม่ออกว่าเป็นอะไร') + '\nพิมพ์ชื่อสินค้าใหม่ได้เลย หรือกด "เปลี่ยนรูปของเดิม"',
    [['เพิ่มของใหม่', 'a=photonew&n=' + n], ['เปลี่ยนรูปของเดิม', 'a=photoedit&n=' + n]]);
}

// Gemini ดูรูปสินค้าแล้วเสนอชื่อสั้นๆ ไม่เกิน 3 ชื่อ (ส่งเฉพาะรูปที่ผู้ใช้ส่งมา)
// ลองหลายรุ่น ถ้ารุ่นแรกล่ม/เกินโควตา · ถ้าทุกรุ่นพัง โยน error พร้อมเหตุผลสั้นๆ ให้แสดงในแชท
function botNamesFromPhoto_(blob) {
  const key = String(PropertiesService.getScriptProperties().getProperty('GEMINI_API_KEY') || '').trim();
  if (!key) throw new Error('ไม่มี GEMINI_API_KEY');
  const prompt = 'This is a photo of a second-hand item to resell (it may be a screenshot of a listing). ' +
    'Suggest 3 short English product names (1-6 words) as used on Facebook Marketplace. Include brand/model/edition only if clearly visible. ' +
    'Examples: "Indoor Grill", "Salton Coffee Press", "Canadian Trivia Board Game". ' +
    'Reply with JSON only: {"names": ["...", "...", "..."]}. If you cannot tell what it is, reply {"names": []}';
  return botPhotoNamesFrom_(botGeminiCall_(key, [{ text: prompt },
    { inline_data: { mime_type: (blob.getContentType && blob.getContentType()) || 'image/jpeg', data: Utilities.base64Encode(blob.getBytes()) } }],
    { temperature: 0.2 }));
}

// ---------- Gemini: เลือกรุ่นที่ยังใช้ได้อัตโนมัติ (Google เลิกรุ่นเก่าเรื่อยๆ → 404) ----------
// ลำดับ: GEMINI_MODEL (ถ้าตั้ง) → รุ่นที่ใช้ได้ล่าสุด → รายชื่อจาก ListModels (flash ใหม่สุดก่อน) → รายชื่อสำรอง
function botModels_(key) {
  const cache = CacheService.getScriptCache();
  const props = PropertiesService.getScriptProperties();
  const list = [];
  const add = m => { m = String(m || '').replace(/^models\//, '').trim(); if (m && list.indexOf(m) < 0) list.push(m); };
  add(props.getProperty('GEMINI_MODEL'));
  add(cache.get('bot_gemini_ok'));
  let names = null;
  try { names = JSON.parse(cache.get('bot_gemini_models') || 'null'); } catch (e) {}
  if (!names) {
    names = [];
    try {
      const r = UrlFetchApp.fetch('https://generativelanguage.googleapis.com/v1beta/models?pageSize=200', { muteHttpExceptions: true, headers: { 'x-goog-api-key': key } });
      if (r.getResponseCode() === 200) names = botRankModels_(JSON.parse(r.getContentText()).models || []);
    } catch (e) {}
    if (names.length) cache.put('bot_gemini_models', JSON.stringify(names), 21600);
  }
  names.forEach(add);
  [BOT_.MODEL, 'gemini-flash-latest', 'gemini-flash-lite-latest', 'gemini-2.5-flash-lite'].forEach(add);
  return list.slice(0, 5);
}

// รุ่น flash ที่ generateContent ได้ เรียงเลขรุ่นใหม่ก่อน · รุ่นเต็มก่อน lite · ไม่เอา tts/image/live/embedding
function botRankModels_(models) {
  const ver = n => Number((n.match(/(\d+(?:\.\d+)?)/) || [0, 0])[1]);
  return models.filter(m => (m.supportedGenerationMethods || []).indexOf('generateContent') >= 0)
    .map(m => String(m.name || '').replace(/^models\//, ''))
    .filter(n => /flash/.test(n) && !/(tts|image|live|audio|embed|thinking|learnlm)/.test(n))
    .sort((a, b) => (/lite/.test(a) - /lite/.test(b)) || (/(preview|exp)/.test(a) - /(preview|exp)/.test(b)) || (ver(b) - ver(a)) || (a.length - b.length));
}

// เรียก Gemini ทีละรุ่นจนกว่าจะได้ · คืนข้อความคำตอบ · ทุกรุ่นพัง → error "Gemini <code>"
function botGeminiCall_(key, parts, config) {
  const models = botModels_(key);
  let why = '';
  for (let i = 0; i < models.length; i++) {
    let res;
    try {
      res = UrlFetchApp.fetch('https://generativelanguage.googleapis.com/v1beta/models/' + models[i] + ':generateContent', {
        method: 'post', contentType: 'application/json', muteHttpExceptions: true, headers: { 'x-goog-api-key': key },
        payload: JSON.stringify({ contents: [{ role: 'user', parts: parts }], generationConfig: config || {} }) });
    } catch (e) { why = 'เชื่อมต่อไม่ได้'; continue; }
    const code = res.getResponseCode();
    if (code !== 200) { why = 'Gemini ' + code; console.error('gemini ' + models[i] + ' ' + code + ' ' + String(res.getContentText()).slice(0, 200)); continue; }
    CacheService.getScriptCache().put('bot_gemini_ok', models[i], 21600);
    const cand = (JSON.parse(res.getContentText()).candidates || [])[0] || {};
    return (((cand.content || {}).parts) || []).filter(p => !p.thought).map(p => p.text || '').join('');
  }
  throw new Error(why || 'Gemini ไม่ตอบ');
}

// อ่านชื่อจากคำตอบ Gemini แบบไม่เคร่ง: {"names":[...]}, [...], [{"name":..}] หรือมี ``` / ข้อความปน
function botPhotoNamesFrom_(txt) {
  const t = String(txt || '');
  let out = null;
  const tries = [t.replace(/```(json)?/gi, '').trim(), (t.match(/\{[\s\S]*\}/) || [''])[0], (t.match(/\[[\s\S]*\]/) || [''])[0]];
  for (let i = 0; i < tries.length && out === null; i++) { try { if (tries[i]) out = JSON.parse(tries[i]); } catch (e) {} }
  let list = Array.isArray(out) ? out : (out && (out.names || out.suggestions || out.name)) || [];
  if (!Array.isArray(list)) list = [list];
  const seen = {};
  return list.map(x => String((x && typeof x === 'object') ? (x.name || x.title || '') : (x || '')).trim())
    .filter(x => x && x.length <= 60 && !seen[x.toLowerCase()] && (seen[x.toLowerCase()] = true)).slice(0, 3);
}

// เก็บรูปสินค้าแบบเล็ก (~800px) ประหยัด Drive: ขอรูปย่อจาก Drive แล้วลบตัวใหญ่
// Drive อาจยังทำรูปย่อไม่เสร็จ → ลอง 3 ครั้ง ถ้าไม่ได้/ไม่เล็กลง ก็เก็บตัวเดิมไว้
function botShrinkPhoto_(folder, file, original) {
  const size = original.getBytes().length;
  for (let i = 0; i < 3; i++) {
    if (i) Utilities.sleep(800);
    let res;
    try {
      res = UrlFetchApp.fetch('https://drive.google.com/thumbnail?sz=w800&id=' + encodeURIComponent(file.getId()),
        { muteHttpExceptions: true, headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken() } });
    } catch (e) { continue; }
    if (res.getResponseCode() !== 200) continue;
    const small = res.getBlob();
    if (!small || !/^image\//.test(small.getContentType() || '')) continue;
    if (small.getBytes().length >= size) return file;
    const smallFile = folder.createFile(small.setName('tama.' + Date.now() + '.jpg'));
    try { DriveApp.getFileById(file.getId()).setTrashed(true); } catch (e) {}
    return smallFile;
  }
  return file;
}

// ---------- ปุ่ม (postback) ----------
function botQuery_(data) {
  const o = {};
  String(data || '').split('&').forEach(kv => { const i = kv.indexOf('='); if (i > 0) o[decodeURIComponent(kv.slice(0, i))] = decodeURIComponent(kv.slice(i + 1)); });
  return o;
}

function botPostback_(uid, st, q) {
  if (q.a === 'help') return botHelp_();
  if (q.n && q.n !== st.nonce) return botText_('ปุ่มนี้หมดอายุแล้ว (มาจากการ์ดก่อนหน้า) ลองพิมพ์ใหม่อีกครั้งครับ');
  switch (q.a) {
    case 'pick': return botPicked_(uid, st, q.id);
    case 'nomatch': return botAskQuery_(st);
    case 'asnew': return botAsNew_(st);
    case 'ok': return botConfirm_(uid, st);
    case 'no': return botNotThis_(st);
    case 'cancel': botClear_(st); delete st.cleanup; delete st.photo; return botText_('ยกเลิกแล้วครับ');
    case 'redo': { const it = st.intent; botClear_(st); return botText_('พิมพ์ใหม่ได้เลยครับ' + (it ? ' เช่น ' + botExample_(it.intent) : '')); }
    case 'same': { const keep = st.intent; botClear_(st); return botText_('โอเค ไม่เพิ่มซ้ำครับ' + (keep && keep.intent === 'product_add' ? ' ถ้าจะบันทึกขายชิ้นนั้น พิมพ์ เช่น "' + keep.name + ' ขายแล้ว 20"' : '')); }
    case 'addnew': st.intent.dupChecked = true; return botRun_(uid, st, st.intent);
    case 'room': st.intent.room = q.r || ''; st.intent.roomAsked = true; return botRun_(uid, st, st.intent);
    case 'field': return botAskField_(st, q.f);
    case 'photonew': st.photoFor = 'new'; st.mode = 'photoWhat'; return botText_('พิมพ์ชื่อสินค้าใหม่ครับ');
    case 'usename': {
      const name = (st.photoNames || [])[Number(q.i)];
      if (!name) return botText_('พิมพ์ชื่อสินค้าใหม่ครับ');
      delete st.photoNames;
      st.mode = null;
      st.intent = { intent: 'product_add', name: name, cost: 0 };
      return botRun_(uid, st, st.intent);
    }
    case 'photoedit': st.photoFor = 'edit'; st.mode = 'photoWhat'; return botText_('พิมพ์ชื่อสินค้าที่จะเปลี่ยนรูปครับ');
    case 'clsold': st.intent = { intent: 'product_sold', fromCleanup: true }; return botPicked_(uid, st, q.id);
    case 'cldup': st.intent = { intent: 'product_delete', fromCleanup: true }; return botPicked_(uid, st, q.id);
    case 'clskip': return botCleanupNext_(st);
    case 'cat': return botFormAnswer_(uid, st, q.v);
    case 'skip': return botFormAnswer_(uid, st, '');
  }
  return null;
}

// ---------- ทำความเข้าใจข้อความ ----------
const BOT_INTENTS_ = ['product_sold', 'product_add', 'product_listed', 'product_edit', 'product_delete', 'product_find', 'product_report',
  'cleanup', 'job_add', 'jobs_view', 'pet_info', 'pet_add', 'pet_edit', 'income', 'poker_add', 'poker_stats', 'help', 'unknown'];

function botParse_(text) {
  const key = String(PropertiesService.getScriptProperties().getProperty('GEMINI_API_KEY') || '').trim();
  if (key) {
    try {
      const it = botGemini_(text, key);
      if (it && BOT_INTENTS_.indexOf(it.intent) !== -1) return it;
    } catch (e) { console.error('gemini', e && e.message); }
  }
  return botSimpleParse_(text);
}

function botGemini_(text, key) {
  const today = fmtDate_(new Date());
  const days = ['อาทิตย์', 'จันทร์', 'อังคาร', 'พุธ', 'พฤหัสบดี', 'ศุกร์', 'เสาร์'];
  const prompt = [
    'คุณแปลงข้อความภาษาไทย/อังกฤษของเจ้าของร้าน (ขายของมือสอง, รับเลี้ยงสัตว์, โป๊กเกอร์) ให้เป็น JSON หนึ่งก้อนเท่านั้น',
    'วันนี้คือ ' + today + ' (วัน' + days[new Date().getDay()] + ') — แปลงวันที่ทุกแบบ เช่น "เมื่อวาน" "ศุกร์นี้" "27/12" เป็น YYYY-MM-DD',
    'เวลาเป็น HH:mm (24 ชม.) ตัวเลขเงินเป็น number ไม่มีสกุลเงิน · ไม่รู้ค่าไหนให้ละไว้ (อย่าเดา)',
    'intent ที่ใช้ได้:',
    '- product_sold {query, price, date} ขายของแล้ว เช่น "grill ขายแล้ว 50"',
    '- product_add {name, cost, date} เพิ่มของ/ได้ของมาใหม่ (cost = ทุน, ฟรี = 0)',
    '- product_listed {query, price, date} ลงขาย/โพสต์ขาย พร้อมราคาตั้ง',
    '- product_edit {query, field: name|cost|photo, value} แก้ชื่อ/ทุน/รูปของสินค้า',
    '- product_delete {query} ลบสินค้า',
    '- product_find {query} หา/ดูสินค้า',
    '- product_report {kind: unsold|sold|profit|stale, period: this_month|last_month|this_year|all, days} สรุป/ถามข้อมูลการขาย กำไร ของค้าง ("วางขายนานเกิน 30 วัน" = stale, days 30)',
    '- cleanup {} เก็บกวาด/ตรวจของซ้ำหรือของค้าง',
    '- job_add {pet, type: Dropin Visit|Boarding|Walking, startDate, endDate, price, tip, room, checkIn, checkOut, sessions, note} งานรับเลี้ยงสัตว์ (room เช่น BR1 BR2 LV = Boarding)',
    '- jobs_view {range: today|tomorrow|week|next_week} ดูงานเลี้ยงสัตว์',
    '- pet_info {pet} ดูข้อมูล/วิธีดูแลสัตว์',
    '- pet_add {} เพิ่มสัตว์ตัวใหม่ (ไม่ต้องดึงรายละเอียด)',
    '- pet_edit {pet} แก้ข้อมูลสัตว์',
    '- income {period: this_month|last_month|this_year|all} รายได้/กำไรรวม',
    '- poker_add {date, rows: [{player, buyin, cashedOut}], rake} ผลโป๊กเกอร์ทั้งวง เช่น "เอ 100 ได้ 150, บี 100 ได้ 50, rake 20"',
    '- poker_stats {player, period} ถามผลโป๊กเกอร์',
    '- help {} ถามวิธีใช้ · unknown {} ไม่เข้าใจ หรือเป็นการคุยกันทั่วไป ไม่ได้สั่งงาน (เช่น "กินข้าวยัง" "555")',
    'ตอบเป็น JSON เช่น {"intent":"product_sold","query":"grill","price":50}',
    'ข้อความ: ' + text
  ].join('\n');
  const txt = botGeminiCall_(key, [{ text: prompt }], { temperature: 0, responseMimeType: 'application/json' })
    .replace(/^```(json)?|```$/g, '').trim();
  const it = JSON.parse(txt);
  return Array.isArray(it) ? it[0] : it;
}

// ใช้เมื่อไม่มี Gemini หรือ Gemini ล่ม: คำสั่งพื้นฐาน
function botSimpleParse_(text) {
  let m;
  if ((m = text.match(/^(.+?)\s*(?:ขายแล้ว|ขายได้|ขาย|sold)\s*\$?\s*([\d.]+)?\s*$/i))) return { intent: 'product_sold', query: m[1].trim(), price: m[2] ? Number(m[2]) : undefined };
  if ((m = text.match(/^(?:เพิ่มของ|เพิ่มสินค้า|เพิ่ม)\s+(.+?)(?:\s+ทุน\s*\$?([\d.]+))?$/i)) && !/^สัตว์/.test(m[1])) return { intent: 'product_add', name: m[1].trim(), cost: m[2] ? Number(m[2]) : 0 };
  if (/^(เพิ่มสัตว์|สัตว์ใหม่)/.test(text)) return { intent: 'pet_add' };
  if ((m = text.match(/^(?:หา|ค้น|find)\s+(.+)$/i))) return { intent: 'product_find', query: m[1].trim() };
  if ((m = text.match(/^(?:ลบ)\s+(.+)$/i))) return { intent: 'product_delete', query: m[1].trim() };
  if (/งานวันนี้/.test(text)) return { intent: 'jobs_view', range: 'today' };
  if (/งานพรุ่งนี้/.test(text)) return { intent: 'jobs_view', range: 'tomorrow' };
  if (/งานสัปดาห์นี้|งานอาทิตย์นี้/.test(text)) return { intent: 'jobs_view', range: 'week' };
  if (/ยังไม่ขาย|ของค้าง/.test(text)) return { intent: 'product_report', kind: 'unsold' };
  if (/กำไร|รายได้/.test(text)) return { intent: 'income', period: /ปีนี้/.test(text) ? 'this_year' : /เดือนก่อน|เดือนที่แล้ว/.test(text) ? 'last_month' : 'this_month' };
  if (/เก็บกวาด|ของซ้ำ/.test(text)) return { intent: 'cleanup' };
  return { intent: 'unknown' };
}

// ---------- ทำตามที่ขอ ----------
function botRun_(uid, st, it) {
  st.intent = it;
  switch (it.intent) {
    case 'product_sold': case 'product_listed': case 'product_edit': case 'product_delete': return botProductTarget_(uid, st, it);
    case 'product_add': return botProductAdd_(st, it);
    case 'product_find': return botProductFind_(st, it);
    case 'product_report': botClear_(st); return botProductReport_(it);
    case 'cleanup': return botCleanupStart_(st);
    case 'job_add': return botJobAdd_(uid, st, it);
    case 'jobs_view': botClear_(st); return botJobsView_(it);
    case 'pet_info': case 'pet_edit': return botPetTarget_(uid, st, it);
    case 'pet_add': return botFormStart_(st, 'pet_add');
    case 'income': botClear_(st); return botIncome_(it);
    case 'poker_add': return botPokerAdd_(st, it);
    case 'poker_stats': botClear_(st); return botPokerStats_(it);
    case 'help': botClear_(st); return botHelp_();
  }
  botClear_(st);
  if (st.isGroup) return null;   // ในกลุ่ม: ไม่ใช่คำสั่ง (คุยกันเอง) → เงียบ
  return botText_('ยังไม่เข้าใจครับ 🙏 ลองพิมพ์ เช่น\n• grill ขายแล้ว 50\n• เพิ่มของ โต๊ะไม้ ทุน 10\n• งานวันนี้\n• กำไรเดือนนี้\nหรือพิมพ์ "เมนู"');
}

function botExample_(intent) {
  return ({ product_sold: '"grill ขายแล้ว 60 เมื่อวาน"', product_add: '"เพิ่มของ โต๊ะไม้ ทุน 10"', product_listed: '"ลงขาย grill 80"',
    job_add: '"Mochi boarding BR1 27-29 ธ.ค. 120"', poker_add: '"เอ 100 ได้ 150, บี 100 ได้ 50"' })[intent] || '"เมนู"';
}

// ---------- สินค้า ----------
function botNorm_(s) { return String(s || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim(); }
function botTokens_(s) { return botNorm_(s).split(' ').filter(Boolean); }

function botScore_(name, query) {
  const n = botNorm_(name), q = botNorm_(query);
  if (!q) return 0;
  let score = 0;
  if (n === q) score += 10;
  else if (n.indexOf(q) !== -1) score += 5;
  const nt = botTokens_(name);
  botTokens_(query).forEach(t => {
    if (nt.indexOf(t) !== -1) score += 2;
    else if (t.length >= 3 && nt.some(w => w.indexOf(t) === 0 || t.indexOf(w) === 0 && w.length >= 3)) score += 1;
  });
  return score;
}

function botSearchProducts_(query, preferUnsold) {
  return getProducts().map(p => ({ p: p, s: botScore_(p.name, query) })).filter(x => x.s > 0)
    .sort((a, b) => (preferUnsold ? (a.p.sold ? 1 : 0) - (b.p.sold ? 1 : 0) : 0) || b.s - a.s || String(b.p.startDate).localeCompare(String(a.p.startDate)))
    .map(x => x.p);
}

function botFindProduct_(id) { return getProducts().find(p => String(p.id) === String(id)) || null; }

function botProductLines_(p) {
  const lines = ['ซื้อ ' + (p.startDate || '-') + ' · ทุน ' + botMoney_(p.cost)];
  if (p.postDate || p.postPrice) lines.push('ลงขาย ' + (p.postDate || '-') + (p.postPrice ? ' · ตั้ง ' + botMoney_(p.postPrice) : ''));
  lines.push(p.sold ? '✅ ขายแล้ว ' + botMoney_(p.salePrice) + ' (' + (p.saleDate || '-') + ')' : '🟡 ยังไม่ขาย');
  return lines;
}

// หาสินค้าเป้าหมาย: เจอหลายชิ้นให้เลือก, เจอชิ้นเดียวขึ้นการ์ดยืนยัน, ไม่เจอให้พิมพ์คำใหม่
function botProductTarget_(uid, st, it) {
  if (!it.query) { st.mode = 'askQuery'; return botText_('ชิ้นไหนครับ? พิมพ์ชื่อสินค้า'); }
  const cands = botSearchProducts_(it.query, it.intent === 'product_sold' || it.intent === 'product_listed');
  if (!cands.length) {
    st.mode = 'askQuery';
    const n = botNewNonce_(st);
    const btns = it.intent === 'product_sold' ? [['เพิ่มใหม่แล้วขาย', 'a=asnew&n=' + n], ['ยกเลิก', 'a=cancel&n=' + n]] : [['ยกเลิก', 'a=cancel&n=' + n]];
    return botText_('ไม่เจอสินค้าที่ชื่อคล้าย "' + it.query + '" ครับ พิมพ์ชื่ออื่นที่ใช้ค้นได้เลย', btns);
  }
  // ชิ้นเดียวที่มีคำค้นครบทั้งคำ → ขึ้นการ์ดยืนยันชิ้นนั้นเลย (กด "ไม่ใช่" แล้วค้นต่อได้)
  const whole = cands.filter(p => botNorm_(p.name).indexOf(botNorm_(it.query)) !== -1);
  if (cands.length === 1 || whole.length === 1) return botPicked_(uid, st, (whole.length === 1 ? whole : cands)[0].id);
  return botPickCards_(st, cands, 'เจอ ' + cands.length + ' ชิ้นที่ชื่อคล้าย "' + it.query + '" — ชิ้นไหนครับ?');
}

function botPickCards_(st, cands, title) {
  const shown = cands.slice(0, BOT_.MAX_CARDS);
  st.mode = 'pick';
  st.cands = shown.map(p => p.id);
  const n = botNewNonce_(st);
  const bubbles = shown.map((p, i) => botBubble_((i + 1) + '. ' + p.name, botProductLines_(p), [['เลือกชิ้นนี้', 'a=pick&id=' + encodeURIComponent(p.id) + '&n=' + n]], p.image));
  const extra = [['ค้นคำอื่น', 'a=nomatch&n=' + n]];
  if (st.intent && st.intent.intent === 'product_sold') extra.push(['เพิ่มเป็นของใหม่', 'a=asnew&n=' + n]);
  extra.push(['ยกเลิก', 'a=cancel&n=' + n]);
  bubbles.push(botBubble_('ไม่ใช่ทั้งหมด', ['ไม่มีชิ้นที่ใช่? ค้นคำอื่น' + (extra.length > 2 ? ' หรือเพิ่มเป็นของใหม่' : '')], extra));
  const note = cands.length > shown.length ? '\n(เจอทั้งหมด ' + cands.length + ' ชิ้น แสดง ' + shown.length + ' อันแรก — พิมพ์ชื่อให้ละเอียดขึ้นได้)' : '';
  return [botText_(title + note + '\nกด "เลือกชิ้นนี้" หรือพิมพ์เลข ถ้าไม่ใช่พิมพ์ "ไม่ใช่"'), botCarousel_('เลือกสินค้า', bubbles)];
}

function botAskQuery_(st) {
  st.mode = 'askQuery';
  delete st.cands;
  const n = botNewNonce_(st);
  const isPet = st.intent && /^(job_add|pet_info|pet_edit)$/.test(st.intent.intent);
  const btns = st.intent && st.intent.intent === 'product_sold' ? [['เพิ่มเป็นของใหม่', 'a=asnew&n=' + n], ['ยกเลิก', 'a=cancel&n=' + n]] : [['ยกเลิก', 'a=cancel&n=' + n]];
  return botText_('โอเค ค้นต่อครับ — พิมพ์' + (isPet ? 'ชื่อสัตว์' : 'ชื่อหรือคำอื่น') + 'ที่ใช้ค้นได้เลย', btns);
}

// ปฏิเสธการ์ดยืนยัน: ถ้าเลือกจากรายการค้นหา ให้ค้นต่อ ไม่ใช่นั้นยกเลิก
function botNotThis_(st) {
  if (st.intent && (st.intent.intent || '').match(/^(product_(sold|listed|edit|delete)|job_add|pet_info|pet_edit)$/) && !st.intent.fromCleanup) return botAskQuery_(st);
  const wasCleanup = st.intent && st.intent.fromCleanup;
  botClear_(st);
  if (wasCleanup) return botCleanupNext_(st);
  return botText_('ยกเลิกแล้วครับ');
}

function botPicked_(uid, st, id) {
  const it = st.intent || {};
  if (/^(job_add|pet_info|pet_edit)$/.test(it.intent)) { it.petId = id; return botRun_(uid, st, it); }
  const p = botFindProduct_(id);
  if (!p) return botText_('ไม่พบสินค้านี้แล้ว (อาจถูกลบไป) ลองค้นใหม่ครับ');
  it.productId = p.id;
  const today = fmtDate_(new Date());
  if (it.intent === 'product_sold') {
    if (it.price === undefined || it.price === null || it.price === '') return botAskFieldFor_(st, 'price', 'ขาย "' + p.name + '" ได้ราคาเท่าไหร่ครับ? (พิมพ์ตัวเลข)');
    it.date = it.date || today;
    const lines = ['ราคาขาย ' + botMoney_(it.price), 'วันที่ ' + it.date, 'กำไร ' + botMoney_(Number(it.price) - p.cost)];
    if (p.sold) lines.push('⚠️ ชิ้นนี้บันทึกขายไว้แล้ว ' + botMoney_(p.salePrice) + ' (' + p.saleDate + ') จะบันทึกทับ');
    return botConfirmCard_(st, 'บันทึกขาย: ' + p.name, lines, p.image);
  }
  if (it.intent === 'product_listed') {
    if (it.price === undefined || it.price === null || it.price === '') return botAskFieldFor_(st, 'price', 'ตั้งราคาขาย "' + p.name + '" เท่าไหร่ครับ?');
    it.date = it.date || today;
    return botConfirmCard_(st, 'ลงขาย: ' + p.name, ['ราคาตั้ง ' + botMoney_(it.price), 'วันที่ลงขาย ' + it.date], p.image);
  }
  if (it.intent === 'product_edit') {
    const f = it.field;
    if (f === 'photo') {
      if (!st.photo) { st.mode = 'awaitPhoto'; return botText_('ส่งรูปใหม่ของ "' + p.name + '" มาได้เลยครับ 📷'); }
      return botConfirmCard_(st, 'เปลี่ยนรูป: ' + p.name, ['ใช้รูปที่เพิ่งส่งมา'], p.image);
    }
    if (f !== 'name' && f !== 'cost') return botAskFieldFor_(st, 'editField', 'จะแก้อะไรของ "' + p.name + '" ครับ? พิมพ์ "ชื่อ" หรือ "ทุน"');
    if (it.value === undefined || it.value === null || it.value === '') return botAskFieldFor_(st, 'value', f === 'name' ? 'ชื่อใหม่ของ "' + p.name + '" คืออะไรครับ?' : 'ทุนใหม่ของ "' + p.name + '" เท่าไหร่ครับ?');
    return botConfirmCard_(st, 'แก้' + (f === 'name' ? 'ชื่อ' : 'ทุน') + ': ' + p.name,
      [f === 'name' ? p.name + ' → ' + it.value : botMoney_(p.cost) + ' → ' + botMoney_(it.value)], p.image);
  }
  if (it.intent === 'product_delete') {
    return botConfirmCard_(st, '🗑️ ลบสินค้า: ' + p.name, botProductLines_(p).concat(['ลบแล้วยังกด "ยกเลิกล่าสุด" เพื่อเอาคืนได้']), p.image);
  }
  return botText_('ยังไม่เข้าใจครับ');
}

function botAsNew_(st) {
  const it = st.intent || {};
  const name = it.query || it.name;
  if (!name) return botText_('พิมพ์ชื่อสินค้าใหม่ครับ');
  st.intent = { intent: 'product_add', name: name, cost: 0, date: fmtDate_(new Date()), dupChecked: true,
    thenSold: it.intent === 'product_sold' ? { price: it.price, date: it.date } : null };
  if (st.intent.thenSold && (it.price === undefined || it.price === null || it.price === '')) return botAskFieldFor_(st, 'soldPrice', 'ขาย "' + name + '" ได้ราคาเท่าไหร่ครับ?');
  return botProductAdd_(st, st.intent);
}

function botProductAdd_(st, it) {
  if (!it.name) { st.mode = 'askField'; st.askField = 'name'; return botText_('ชื่อสินค้าคืออะไรครับ?'); }
  if (!it.dupChecked) {
    const similar = botSearchProducts_(it.name, false).filter(p => botScore_(p.name, it.name) >= 2);
    if (similar.length) {
      const shown = similar.slice(0, BOT_.MAX_CARDS);
      st.mode = 'dupCheck';
      const n = botNewNonce_(st);
      const bubbles = shown.map(p => botBubble_(p.name, botProductLines_(p), [['ชิ้นนี้แหละ', 'a=same&n=' + n]], p.image));
      bubbles.push(botBubble_('คนละชิ้นกัน', ['เพิ่ม "' + it.name + '" เป็นของใหม่'], [['เพิ่มเป็นของใหม่', 'a=addnew&n=' + n], ['ยกเลิก', 'a=cancel&n=' + n]]));
      return [botText_('มีของชื่อคล้าย "' + it.name + '" อยู่แล้ว ' + similar.length + ' ชิ้น — เป็นชิ้นเดียวกันไหมครับ?'), botCarousel_('ของที่ชื่อคล้ายกัน', bubbles)];
    }
  }
  it.date = it.date || fmtDate_(new Date());
  const lines = ['ทุน ' + botMoney_(it.cost || 0), 'วันที่ได้มา ' + it.date];
  if (st.photo) lines.push('📷 ใช้รูปที่ส่งมา');
  if (it.thenSold) lines.push('แล้วบันทึกขาย ' + botMoney_(it.thenSold.price) + ' วันที่ ' + (it.thenSold.date || fmtDate_(new Date())));
  return botConfirmCard_(st, 'เพิ่มสินค้า: ' + it.name, lines);
}

function botProductFind_(st, it) {
  botClear_(st);
  const cands = botSearchProducts_(it.query || '', false);
  if (!cands.length) return botText_('ไม่เจอสินค้าที่ชื่อคล้าย "' + (it.query || '') + '" ครับ');
  const shown = cands.slice(0, BOT_.MAX_CARDS);
  return [botText_('เจอ ' + cands.length + ' ชิ้น' + (cands.length > shown.length ? ' (แสดง ' + shown.length + ' อันแรก)' : '')),
    botCarousel_('ผลค้นหาสินค้า', shown.map(p => botBubble_(p.name, botProductLines_(p), [], p.image)))];
}

function botDaysBetween_(a, b) {
  const da = parseDate_(a), db = parseDate_(b);
  return da && db ? Math.round((db.getTime() - da.getTime()) / 86400000) : null;
}

function botPeriodRange_(period) {
  const now = new Date();
  const y = now.getFullYear(), m = now.getMonth();
  const key = d => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0');
  if (period === 'last_month') { const d = new Date(y, m - 1, 1); return { label: 'เดือนที่แล้ว (' + key(d) + ')', months: [key(d)] }; }
  if (period === 'this_year') { const ms = []; for (let i = 0; i <= m; i++) ms.push(y + '-' + String(i + 1).padStart(2, '0')); return { label: 'ปีนี้ (' + y + ')', months: ms, year: String(y) }; }
  if (period === 'all') return { label: 'ทั้งหมด', months: null };
  return { label: 'เดือนนี้ (' + key(now) + ')', months: [key(now)] };
}

function botProductReport_(it) {
  const today = fmtDate_(new Date());
  const products = getProducts();
  if (it.kind === 'unsold' || it.kind === 'stale') {
    const minDays = it.kind === 'stale' ? Number(it.days) || 30 : 0;
    const list = products.filter(p => !p.sold).map(p => ({ p: p, d: botDaysBetween_(p.postDate || p.startDate, today) }))
      .filter(x => x.d === null ? minDays === 0 : x.d >= minDays).sort((a, b) => (b.d || 0) - (a.d || 0));
    if (!list.length) return botText_(minDays ? 'ไม่มีของที่ค้างนานเกิน ' + minDays + ' วันครับ 🎉' : 'ขายหมดแล้วครับ 🎉');
    const head = minDays ? 'ของที่' + (it.kind === 'stale' ? 'ลงขาย/ซื้อมา' : '') + 'นานเกิน ' + minDays + ' วันแล้วยังไม่ขาย ' + list.length + ' ชิ้น' : 'ยังไม่ขาย ' + list.length + ' ชิ้น';
    return botText_(head + ':\n' + list.slice(0, 40).map((x, i) => (i + 1) + '. ' + x.p.name + (x.d !== null ? ' — ' + x.d + ' วัน' : '') + (x.p.postPrice ? ' · ตั้ง ' + botMoney_(x.p.postPrice) : '')).join('\n') +
      (list.length > 40 ? '\n…และอีก ' + (list.length - 40) + ' ชิ้น' : ''));
  }
  if (it.kind === 'profit') return botIncome_({ period: it.period });
  const r = botPeriodRange_(it.period);
  const sold = products.filter(p => p.sold && (!r.months || r.months.indexOf(String(p.saleDate).substring(0, 7)) !== -1));
  const total = sold.reduce((s, p) => s + p.salePrice, 0), profit = sold.reduce((s, p) => s + p.salePrice - p.cost, 0);
  return botText_('ขายของ ' + r.label + ': ' + sold.length + ' ชิ้น\nยอดขาย ' + botMoney_(total) + ' · กำไร ' + botMoney_(profit) +
    (sold.length ? '\n' + sold.slice(0, 20).map(p => '• ' + p.name + ' ' + botMoney_(p.salePrice) + ' (' + p.saleDate + ')').join('\n') : ''));
}

// ---------- เก็บกวาด: ไล่ถามทีละชิ้น ----------
function botCleanupStart_(st) {
  botClear_(st);
  const today = fmtDate_(new Date());
  const products = getProducts();
  const sold = products.filter(p => p.sold);
  const queue = [];
  products.filter(p => !p.sold).forEach(p => {
    const twin = sold.filter(s => botScore_(s.name, p.name) >= 2).sort((a, b) => botScore_(b.name, p.name) - botScore_(a.name, p.name))[0];
    const age = botDaysBetween_(p.startDate, today);
    if (twin) queue.push({ id: p.id, twin: twin.id });
    else if (age !== null && age >= 60) queue.push({ id: p.id });
  });
  if (!queue.length) return botText_('ไม่เจอของที่น่าจะซ้ำหรือค้างนานครับ 🎉');
  st.cleanup = { queue: queue, i: 0 };
  return [botText_('เจอ ' + queue.length + ' ชิ้นที่ควรตรวจ (น่าจะซ้ำกับของที่ขายแล้ว หรือค้างเกิน 60 วัน) ไล่ทีละชิ้นนะครับ — พิมพ์ "หยุด" เมื่อไหร่ก็ได้')]
    .concat(botCleanupCard_(st));
}

function botCleanupCard_(st) {
  const c = st.cleanup;
  while (c && c.i < c.queue.length) {
    const q = c.queue[c.i];
    const p = botFindProduct_(q.id);
    if (!p || p.sold) { c.i++; continue; }
    const twin = q.twin ? botFindProduct_(q.twin) : null;
    const lines = botProductLines_(p);
    if (twin) lines.push('คล้าย: ' + twin.name + ' — ขายแล้ว ' + botMoney_(twin.salePrice) + ' (' + twin.saleDate + ')');
    const n = botNewNonce_(st);
    st.mode = 'cleanup';
    return [botCard_('ตรวจ ' + (c.i + 1) + '/' + c.queue.length + ': ' + p.name, lines,
      [['ขายแล้ว', 'a=clsold&id=' + encodeURIComponent(p.id) + '&n=' + n], ['ซ้ำ ลบทิ้ง', 'a=cldup&id=' + encodeURIComponent(p.id) + '&n=' + n],
        ['ยังไม่ขาย ข้าม', 'a=clskip&n=' + n], ['หยุด', 'a=cancel&n=' + n]], p.image)];
  }
  delete st.cleanup;
  botClear_(st);
  return [botText_('ตรวจครบแล้วครับ ✅')];
}

function botCleanupNext_(st) {
  if (!st.cleanup) return botText_('ไม่มีรายการเก็บกวาดค้างอยู่ครับ');
  st.cleanup.i++;
  return botCleanupCard_(st);
}

// ---------- สัตว์ / งาน ----------
function botSearchPets_(q) {
  return getPetSitterData().map(p => ({ p: p, s: botScore_(p.name, q) })).filter(x => x.s > 0).sort((a, b) => b.s - a.s).map(x => x.p);
}
function botFindPet_(id) { return getPetSitterData().find(p => String(p.id).toLowerCase() === String(id).toLowerCase()) || null; }

function botPetTarget_(uid, st, it) {
  if (it.petId) {
    const p = botFindPet_(it.petId);
    if (!p) { delete it.petId; return botText_('ไม่พบสัตว์ตัวนี้แล้วครับ'); }
    if (it.intent === 'pet_info') { botClear_(st); return botPetInfo_(p); }
    return botPetEditMenu_(st, p);
  }
  if (!it.pet) { st.mode = 'askQuery'; return botText_('ตัวไหนครับ? พิมพ์ชื่อสัตว์'); }
  const cands = botSearchPets_(it.pet);
  if (!cands.length) { st.mode = 'askQuery'; return botText_('ไม่เจอสัตว์ชื่อ "' + it.pet + '" ครับ พิมพ์ชื่ออื่นได้เลย (หรือ "เพิ่มสัตว์" เพื่อเพิ่มตัวใหม่)'); }
  if (cands.length === 1) { it.petId = cands[0].id; return botPetTarget_(uid, st, it); }
  return botPetPick_(st, cands, it.pet);
}

function botPetPick_(st, cands, q) {
  const shown = cands.slice(0, BOT_.MAX_CARDS);
  st.mode = 'pick';
  st.cands = shown.map(p => p.id);
  const n = botNewNonce_(st);
  const bubbles = shown.map((p, i) => botBubble_((i + 1) + '. ' + p.name, [(p.category || 'สัตว์') + ' · เจ้าของ ' + (p.owner || '-')],
    [['ตัวนี้', 'a=pick&id=' + encodeURIComponent(p.id) + '&n=' + n]], p.image));
  bubbles.push(botBubble_('ไม่ใช่ทั้งหมด', ['ค้นชื่ออื่น'], [['ค้นชื่ออื่น', 'a=nomatch&n=' + n], ['ยกเลิก', 'a=cancel&n=' + n]]));
  return [botText_('เจอ ' + cands.length + ' ตัวที่ชื่อคล้าย "' + q + '" — ตัวไหนครับ?'), botCarousel_('เลือกสัตว์', bubbles)];
}

function botPetInfo_(p) {
  const c = p.careDetail || {};
  const lines = [p.name + ' (' + (p.category || 'สัตว์') + ')', 'เจ้าของ: ' + (p.owner || '-')];
  if (p.location) lines.push('ที่อยู่: ' + p.location);
  if (p.room) lines.push('ห้อง: ' + p.room);
  if (p.sheetNote) lines.push('โน้ต: ' + p.sheetNote);
  const care = Object.keys(BOT_CARE_LABELS_).filter(k => toText_(c[k])).map(k => '• ' + BOT_CARE_LABELS_[k] + ': ' + toText_(c[k]));
  if (care.length) { lines.push('', 'การดูแล:'); Array.prototype.push.apply(lines, care); }
  if (p.newestJobDate) lines.push('', 'งานล่าสุด: ' + p.newestJobDate);
  return botText_(lines.join('\n').substring(0, 4900));
}

function botPetEditMenu_(st, p) {
  st.intent.petId = p.id;
  st.mode = 'editMenu';
  const n = botNewNonce_(st);
  const btn = (k, label) => [label, 'a=field&f=' + k + '&n=' + n];
  const basic = Object.keys(BOT_PET_FIELDS_).map(k => btn(k, BOT_PET_FIELDS_[k]));
  const careKeys = Object.keys(BOT_CARE_LABELS_);
  const care1 = careKeys.slice(0, 10).map(k => btn('c_' + k, BOT_CARE_LABELS_[k]));
  const care2 = careKeys.slice(10).map(k => btn('c_' + k, BOT_CARE_LABELS_[k]));
  return [botText_('จะแก้อะไรของ ' + p.name + ' ครับ? กดเลือกช่อง'),
    botCarousel_('แก้ข้อมูลสัตว์', [botBubble_('ข้อมูลหลัก', [], basic), botBubble_('การดูแล (1)', [], care1), botBubble_('การดูแล (2)', [], care2)])];
}

function botAskField_(st, f) {
  const p = botFindPet_(st.intent && st.intent.petId);
  if (!p) return botText_('ไม่พบสัตว์ตัวนี้แล้วครับ');
  const isCare = f.indexOf('c_') === 0;
  const key = isCare ? f.slice(2) : f;
  const label = isCare ? BOT_CARE_LABELS_[key] : BOT_PET_FIELDS_[key];
  if (!label) return botText_('ไม่รู้จักช่องนี้ครับ');
  const cur = isCare ? toText_((p.careDetail || {})[key]) : toText_(key === 'note' ? p.sheetNote : p[key]);
  st.intent.field = f;
  st.mode = 'askField';
  st.askField = 'petValue';
  return botText_('พิมพ์ ' + label + ' ใหม่ของ ' + p.name + (cur ? '\n(ตอนนี้: ' + cur + ')' : '') + '\nพิมพ์ "-" เพื่อล้างค่า');
}

function botAskFieldFor_(st, field, question) {
  st.mode = 'askField';
  st.askField = field;
  return botText_(question);
}

// คำตอบของคำถามทีละช่อง (ไม่ส่งให้ Gemini)
function botFieldAnswer_(uid, st, text) {
  const it = st.intent || {};
  const f = st.askField;
  delete st.askField;
  st.mode = null;
  const num = () => { const n = toNumber_(text); return /\d/.test(text) ? n : null; };
  if (f === 'price' || f === 'soldPrice') {
    const v = num();
    if (v === null) { st.mode = 'askField'; st.askField = f; return botText_('พิมพ์เป็นตัวเลขครับ เช่น 50'); }
    if (f === 'soldPrice') { it.thenSold = it.thenSold || {}; it.thenSold.price = v; return botProductAdd_(st, it); }
    it.price = v;
    if (it.intent === 'job_add') return botJobAdd_(uid, st, it);
    return botPicked_(uid, st, it.productId);
  }
  if (f === 'value') { it.value = it.field === 'cost' ? (num() || 0) : text; return botPicked_(uid, st, it.productId); }
  if (f === 'editField') { it.field = /ทุน|cost/i.test(text) ? 'cost' : /รูป|photo/i.test(text) ? 'photo' : 'name'; return botPicked_(uid, st, it.productId); }
  if (f === 'name') { it.name = text; return botProductAdd_(st, it); }
  if (f === 'startDate') { it.startDate = botDateFromText_(text); if (!it.startDate) { st.mode = 'askField'; st.askField = f; return botText_('พิมพ์วันที่ เช่น 27/12 หรือ 2026-12-27'); } return botJobAdd_(uid, st, it); }
  if (f === 'petValue') {
    it.value = text === '-' ? '' : text;
    const p = botFindPet_(it.petId);
    const isCare = it.field.indexOf('c_') === 0, key = isCare ? it.field.slice(2) : it.field;
    const label = isCare ? BOT_CARE_LABELS_[key] : BOT_PET_FIELDS_[key];
    const cur = isCare ? toText_((p.careDetail || {})[key]) : toText_(key === 'note' ? p.sheetNote : p[key]);
    return botConfirmCard_(st, 'แก้ ' + label + ': ' + p.name, [(cur || '(ว่าง)') + ' → ' + (it.value || '(ว่าง)')]);
  }
  return botText_('ยังไม่เข้าใจครับ');
}

function botDateFromText_(text) {
  const t = String(text).trim();
  let m = t.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (m) return m[1] + '-' + m[2].padStart(2, '0') + '-' + m[3].padStart(2, '0');
  m = t.match(/^(\d{1,2})[\/.-](\d{1,2})(?:[\/.-](\d{2,4}))?$/);
  if (m) {
    const now = new Date();
    let y = m[3] ? Number(m[3].length === 2 ? '20' + m[3] : m[3]) : now.getFullYear();
    return y + '-' + m[2].padStart(2, '0') + '-' + m[1].padStart(2, '0');
  }
  if (/^วันนี้$/.test(t)) return fmtDate_(new Date());
  if (/^พรุ่งนี้$/.test(t)) { const d = new Date(); d.setDate(d.getDate() + 1); return fmtDate_(d); }
  return '';
}

// ฟอร์มเพิ่มสัตว์ทีละช่อง (ข้อมูลอาจเป็นความลับ จึงไม่ส่งให้ Gemini)
const BOT_PET_FORM_ = [
  { k: 'name', q: 'ชื่อสัตว์ตัวใหม่คืออะไรครับ?', required: true },
  { k: 'category', q: 'ประเภทอะไรครับ?', choices: ['Cat', 'Dog', 'Rabbit', 'Bird'] },
  { k: 'owner', q: 'ชื่อเจ้าของครับ?' },
  { k: 'location', q: 'ที่อยู่ (Location) ครับ?' },
  { k: 'room', q: 'ห้อง / ยูนิต ครับ?' },
  { k: 'note', q: 'โน้ต (เช่น เบอร์ buzzer รหัส lockbox) ครับ?' }
];

function botFormStart_(st, kind) {
  botClear_(st);
  st.mode = 'form';
  st.form = { kind: kind, i: 0, v: {} };
  return botFormAsk_(st);
}

function botFormAsk_(st) {
  const step = BOT_PET_FORM_[st.form.i];
  const n = botNewNonce_(st);
  const btns = (step.choices || []).map(c => [c, 'a=cat&v=' + encodeURIComponent(c) + '&n=' + n]);
  if (!step.required) btns.push(['ข้าม', 'a=skip&n=' + n]);
  btns.push(['ยกเลิก', 'a=cancel&n=' + n]);
  return botText_('(' + (st.form.i + 1) + '/' + BOT_PET_FORM_.length + ') ' + step.q, btns);
}

function botFormAnswer_(uid, st, text) {
  if (!st.form) return null;
  const step = BOT_PET_FORM_[st.form.i];
  if (step.required && !text) return botText_('ช่องนี้ต้องใส่ครับ — ' + step.q);
  st.form.v[step.k] = text === '-' ? '' : text;
  st.form.i++;
  if (st.form.i < BOT_PET_FORM_.length) { st.mode = 'form'; return botFormAsk_(st); }
  const v = st.form.v;
  st.intent = { intent: 'pet_add', data: v };
  delete st.form;
  return botConfirmCard_(st, 'เพิ่มสัตว์: ' + v.name, Object.keys(BOT_PET_FIELDS_).filter(k => k !== 'name').map(k => BOT_PET_FIELDS_[k] + ': ' + (v[k] || '-')));
}

function botJobAdd_(uid, st, it) {
  if (!it.petId) {
    if (!it.pet) { st.mode = 'askQuery'; return botText_('งานของสัตว์ตัวไหนครับ? พิมพ์ชื่อ'); }
    const cands = botSearchPets_(it.pet);
    if (!cands.length) { st.mode = 'askQuery'; return botText_('ไม่เจอสัตว์ชื่อ "' + it.pet + '" ครับ พิมพ์ชื่ออื่นได้เลย (ถ้าเป็นตัวใหม่ พิมพ์ "เพิ่มสัตว์" ก่อน)'); }
    if (cands.length > 1) return botPetPick_(st, cands, it.pet);
    it.petId = cands[0].id;
  }
  const p = botFindPet_(it.petId);
  if (!p) return botText_('ไม่พบสัตว์ตัวนี้แล้วครับ');
  if (it.room && !it.type) it.type = 'Boarding';
  it.type = /board/i.test(it.type || '') ? 'Boarding' : /walk/i.test(it.type || '') ? 'Walking' : 'Dropin Visit';
  if (!it.startDate) return botAskFieldFor_(st, 'startDate', 'งานของ ' + p.name + ' เริ่มวันไหนครับ? (เช่น 27/12)');
  it.endDate = it.endDate && it.endDate >= it.startDate ? it.endDate : it.startDate;
  if (it.price === undefined || it.price === null || it.price === '') return botAskFieldFor_(st, 'price', 'ค่าบริการเท่าไหร่ครับ? (พิมพ์ตัวเลข)');
  if (it.type === 'Boarding') {
    const rd = getRooms();
    if (it.room) {
      const room = rd.rooms.find(r => sameName_(r.name, it.room));
      if (!room) { it.room = ''; it.roomAsked = false; }
      else {
        it.room = room.name;
        const problem = botRoomProblem_(it);
        if (problem) {
          const free = botFreeRooms_(it);
          botClear_(st);
          return botText_('จองห้องไม่ได้ ❌ ' + problem + (free.length ? '\nห้องที่ว่างช่วงนั้น: ' + free.join(', ') + ' — พิมพ์ใหม่พร้อมห้องที่ว่างได้เลย' : '\nช่วงนั้นไม่มีห้องว่างเลยครับ'));
        }
      }
    }
    if (!it.room && !it.roomAsked) {
      const free = botFreeRooms_(it);
      const n = botNewNonce_(st);
      st.mode = 'askRoom';
      return botText_('Boarding ของ ' + p.name + ' ' + botSpan_(it) + ' จะใช้ห้องไหนครับ?' + (free.length ? '' : '\n(ช่วงนั้นไม่มีห้องว่าง)'),
        free.map(r => [r, 'a=room&r=' + encodeURIComponent(r) + '&n=' + n]).concat([['ไม่ระบุห้อง', 'a=room&r=&n=' + n], ['ยกเลิก', 'a=cancel&n=' + n]]));
    }
  }
  const lines = [it.type + (it.room ? ' · ห้อง ' + it.room : ''), botSpan_(it), 'ราคา ' + botMoney_(it.price) + (it.tip ? ' · ทิป ' + botMoney_(it.tip) : '')];
  if (it.note) lines.push('โน้ต: ' + it.note);
  return botConfirmCard_(st, 'เพิ่มงาน: ' + p.name, lines, p.image);
}

function botSpan_(it) {
  return it.startDate + (it.checkIn ? ' ' + fmtTime_(it.checkIn) : '') + (it.endDate !== it.startDate || it.checkOut ? ' → ' + it.endDate + (it.checkOut ? ' ' + fmtTime_(it.checkOut) : '') : '');
}

// ตรวจห้องชนด้วยกฎเดียวกับ saveJob (ไม่บันทึกอะไร) — คืนข้อความปัญหา หรือ '' ถ้าจองได้
function botRoomProblem_(it) {
  try {
    const ss = ss_();
    checkRoomBooking_(ss, readJobs_(ss.getSheetByName(CONFIG.SHEETS.JOBS)), { jobId: '', petId: it.petId, room: it.room,
      startDate: it.startDate, startTime: fmtTime_(it.checkIn), endDate: it.endDate, endTime: fmtTime_(it.checkOut) }, null);
    return '';
  } catch (e) { return e.message; }
}

function botFreeRooms_(it) {
  return getRooms().rooms.filter(r => r.open).map(r => r.name).filter(name => !botRoomProblem_(Object.assign({}, it, { room: name })));
}

function botJobsView_(it) {
  const today = parseDate_(fmtDate_(new Date()));
  let from = new Date(today.getTime()), to = new Date(today.getTime()), label = 'วันนี้';
  if (it.range === 'tomorrow') { from.setDate(from.getDate() + 1); to = new Date(from.getTime()); label = 'พรุ่งนี้'; }
  else if (it.range === 'week') { to.setDate(to.getDate() + 6); label = '7 วันนี้'; }
  else if (it.range === 'next_week') { from.setDate(from.getDate() + 7); to.setDate(to.getDate() + 13); label = 'สัปดาห์หน้า'; }
  const f = fmtDate_(from), t = fmtDate_(to);
  const pets = {};
  getPetSitterData().forEach(p => { pets[String(p.id).toLowerCase()] = p; });
  const jobs = readJobs_(ss_().getSheetByName(CONFIG.SHEETS.JOBS)).map(r => ({ petId: toText_(r[1]), type: toText_(r[2]) || 'Dropin Visit',
    start: fmtDate_(r[4]), end: fmtDate_(r[5]) || fmtDate_(r[4]), room: toText_(r[12]), inT: fmtTime_(r[13]), outT: fmtTime_(r[14]) }))
    .filter(j => j.start && j.start <= t && j.end >= f).sort((a, b) => a.start.localeCompare(b.start));
  if (!jobs.length) return botText_('ไม่มีงาน' + label + 'ครับ (' + f + (f !== t ? ' ถึง ' + t : '') + ')');
  return botText_('งาน' + label + ' ' + jobs.length + ' งาน:\n' + jobs.map(j => {
    const p = pets[j.petId.toLowerCase()] || {};
    return '• ' + (p.name || j.petId) + ' — ' + j.type + (j.room ? ' ห้อง ' + j.room : '') + '\n   ' + j.start + (j.inT ? ' ' + j.inT : '') +
      (j.end !== j.start || j.outT ? ' → ' + j.end + (j.outT ? ' ' + j.outT : '') : '') + (p.owner ? ' · ' + p.owner : '');
  }).join('\n'));
}

// สูตรเดียวกับหน้าภาพรวมกำไรในแอป: ได้แล้ว = Pet (ไม่รวมจองล่วงหน้า) + กำไรขายของ
function botIncome_(it) {
  const s = getRevenueSummary();
  const md = s.monthlyData || {};
  const r = botPeriodRange_(it.period);
  const months = r.months || Object.keys(md);
  let pet = 0, booked = 0, product = 0, sold = 0;
  months.forEach(k => {
    const m = md[k];
    if (!m) return;
    const b = m.PetBooked || 0;
    pet += (m.PetProfit || 0) - b; booked += b; product += m.ProductProfit || 0; sold += m.SoldCount || 0;
  });
  return botText_('กำไรที่ได้แล้ว ' + r.label + ': ' + botMoney_(pet + product) + '\n• Pet Sitter ' + botMoney_(pet) + '\n• ขายของ ' + botMoney_(product) + ' (' + sold + ' ชิ้น)' +
    (booked ? '\n• จองล่วงหน้าอีก ' + botMoney_(booked) : ''));
}

// ---------- โป๊กเกอร์ ----------
function botPokerAdd_(st, it) {
  const rows = (it.rows || []).filter(r => r && r.player).map(r => ({ player: String(r.player).trim(), buyin: toNumber_(r.buyin), cashedOut: toNumber_(r.cashedOut) }));
  if (!rows.length) { botClear_(st); return botText_('ไม่เจอผู้เล่นในข้อความครับ ลองพิมพ์ เช่น "เอ 100 ได้ 150, บี 100 ได้ 50, rake 20"'); }
  it.rows = rows;
  it.date = it.date || fmtDate_(new Date());
  it.rake = toNumber_(it.rake);
  const buy = rows.reduce((s, r) => s + r.buyin, 0), out = rows.reduce((s, r) => s + r.cashedOut, 0);
  const lines = rows.map(r => r.player + ': ซื้อ ' + r.buyin + ' ได้ ' + r.cashedOut + ' (' + (r.cashedOut - r.buyin >= 0 ? '+' : '') + (r.cashedOut - r.buyin) + ' = ' + botMoney_((r.cashedOut - r.buyin) / CONFIG.CHIPS_PER_CAD) + ')');
  if (it.rake) lines.push('Rake ' + it.rake + ' ชิป');
  const diff = buy - out - it.rake;
  lines.push(diff === 0 ? '✅ ยอดชิปตรงกัน' : '⚠️ ชิปไม่ตรงกัน: ซื้อรวม ' + buy + ' แต่ได้คืน+rake ' + (out + it.rake) + ' (ต่าง ' + diff + ')');
  return botConfirmCard_(st, 'บันทึกโป๊กเกอร์ ' + it.date, lines);
}

function botPokerStats_(it) {
  const d = getPokerData();
  const res = d.results || [];
  const r = botPeriodRange_(it.period || 'all');
  const inRange = res.filter(x => !r.months || r.months.indexOf(String(x.date).substring(0, 7)) !== -1);
  const by = {};
  inRange.forEach(x => { const k = String(x.player); const o = by[k] || (by[k] = { n: 0, chips: 0, cad: 0 }); o.n++; o.chips += Number(x.lossGainChips) || 0; o.cad += Number(x.payoutCAD) || 0; });
  let names = Object.keys(by);
  if (it.player) names = names.filter(n => botScore_(n, it.player) > 0);
  if (!names.length) return botText_('ไม่มีผลโป๊กเกอร์' + (it.player ? 'ของ ' + it.player : '') + ' ' + r.label + 'ครับ');
  names.sort((a, b) => by[b].cad - by[a].cad);
  return botText_('ผลโป๊กเกอร์ ' + r.label + ':\n' + names.map(n => '• ' + n + ': ' + (by[n].chips >= 0 ? '+' : '') + by[n].chips + ' ชิป = ' + botMoney_(by[n].cad) + ' (' + by[n].n + ' ครั้ง)').join('\n'));
}

// ---------- การ์ดยืนยัน + บันทึก + ยกเลิกล่าสุด ----------
function botConfirmCard_(st, title, lines, image) {
  st.mode = 'confirm';
  const n = botNewNonce_(st);
  return [botCard_(title, lines, [['✅ บันทึก', 'a=ok&n=' + n], ['✏️ แก้', 'a=redo&n=' + n], ['❌ ไม่ใช่', 'a=no&n=' + n]], image)];
}

function botConfirm_(uid, st) {
  const it = st.intent;
  if (st.mode !== 'confirm' || !it) return botText_('ไม่มีอะไรรอบันทึกครับ');
  const done = botExecute_(uid, st, it);
  const wasCleanup = it.fromCleanup && st.cleanup;
  botClear_(st);
  const out = [botText_(done + '\nพิมพ์ "ยกเลิกล่าสุด" ถ้าต้องการย้อน')];
  if (wasCleanup) { st.cleanup.i++; return out.concat(botCleanupCard_(st)); }
  return out;
}

function botProductPayload_(p) {
  return { id: p.id, name: p.name, startDate: p.startDate, cost: p.cost, postDate: p.postDate, postPrice: p.postPrice,
    sold: p.sold, saleDate: p.saleDate, salePrice: p.salePrice, note: p.note };
}

function botExecute_(uid, st, it) {
  const today = fmtDate_(new Date());
  switch (it.intent) {
    case 'product_sold': {
      const p = botFindProduct_(it.productId);
      if (!p) throw new Error('ไม่พบสินค้านี้แล้ว');
      markAsSold(p.id, it.price, it.date || today);
      botSetUndo_(uid, { kind: 'product', before: botProductPayload_(p), label: 'บันทึกขาย ' + p.name });
      return 'บันทึกขาย "' + p.name + '" ' + botMoney_(it.price) + ' (' + (it.date || today) + ') แล้ว ✅';
    }
    case 'product_listed': {
      const p = botFindProduct_(it.productId);
      if (!p) throw new Error('ไม่พบสินค้านี้แล้ว');
      updateProduct(Object.assign(botProductPayload_(p), { postDate: it.date || today, postPrice: it.price }));
      botSetUndo_(uid, { kind: 'product', before: botProductPayload_(p), label: 'ลงขาย ' + p.name });
      return 'บันทึกว่าลงขาย "' + p.name + '" ราคา ' + botMoney_(it.price) + ' แล้ว ✅';
    }
    case 'product_edit': {
      const p = botFindProduct_(it.productId);
      if (!p) throw new Error('ไม่พบสินค้านี้แล้ว');
      if (it.field === 'photo') {
        const before = botProductPicture_(p.id);
        botAttachPhoto_(p.id, st.photo);
        delete st.photo;
        botSetUndo_(uid, { kind: 'picture', id: p.id, before: before, label: 'เปลี่ยนรูป ' + p.name });
        return 'เปลี่ยนรูปของ "' + p.name + '" แล้ว ✅';
      }
      const upd = botProductPayload_(p);
      if (it.field === 'name') upd.name = String(it.value); else upd.cost = toNumber_(it.value);
      updateProduct(upd);
      botSetUndo_(uid, { kind: 'product', before: botProductPayload_(p), label: 'แก้ ' + p.name });
      return 'แก้ "' + p.name + '" แล้ว ✅';
    }
    case 'product_delete': {
      const p = botFindProduct_(it.productId);
      if (!p) throw new Error('ไม่พบสินค้านี้แล้ว');
      const rowVals = botProductRow_(p.id);
      deleteProduct(p.id);
      botSetUndo_(uid, { kind: 'restoreProduct', row: rowVals, label: 'ลบ ' + p.name });
      return 'ลบ "' + p.name + '" แล้ว 🗑️';
    }
    case 'product_add': {
      const sold = !!it.thenSold;
      const before = getProducts().map(p => p.id);
      addProduct({ name: it.name, startDate: it.date || today, cost: it.cost || 0, sold: sold,
        saleDate: sold ? (it.thenSold.date || today) : '', salePrice: sold ? it.thenSold.price : '' });
      const added = getProducts().find(p => before.indexOf(p.id) === -1);
      if (added && st.photo) { botAttachPhoto_(added.id, st.photo); delete st.photo; }
      if (added) botSetUndo_(uid, { kind: 'deleteProduct', id: added.id, label: 'เพิ่ม ' + it.name });
      return 'เพิ่ม "' + it.name + '" แล้ว ✅' + (sold ? ' และบันทึกขาย ' + botMoney_(it.thenSold.price) : '');
    }
    case 'job_add': {
      const p = botFindPet_(it.petId);
      const newId = botRandom_(8);   // hex 8 ตัว: saveJob ใช้เป็น JobID
      saveJob({ newId: newId, petId: it.petId, serviceType: it.type, startDate: it.startDate, endDate: it.endDate, price: it.price, tip: it.tip || 0,
        sessions: it.sessions || '', note: it.note || '', room: it.type === 'Boarding' ? (it.room || '') : '',
        checkInTime: it.room ? fmtTime_(it.checkIn) : '', checkOutTime: it.room ? fmtTime_(it.checkOut) : '' });
      botSetUndo_(uid, { kind: 'deleteJob', jobId: newId, petId: it.petId, label: 'เพิ่มงาน ' + (p ? p.name : '') });
      return 'เพิ่มงานของ ' + (p ? p.name : '') + ' แล้ว ✅' + (it.room ? ' (ห้อง ' + it.room + ' — ขึ้นในตารางห้องของแอปแล้ว)' : '');
    }
    case 'pet_add': {
      const v = it.data;
      const before = getPetSitterData().map(p => p.id);
      addAnimal({ name: v.name, category: v.category || 'Cat', owner: v.owner || '', location: v.location || '', room: v.room || '', note: v.note || '', careDetail: {} });
      const added = getPetSitterData().find(p => before.indexOf(p.id) === -1);
      if (added) botSetUndo_(uid, { kind: 'deletePet', id: added.id, label: 'เพิ่มสัตว์ ' + v.name });
      return 'เพิ่ม ' + v.name + ' แล้ว ✅ (แก้ข้อมูลการดูแลได้โดยพิมพ์ "แก้ข้อมูล ' + v.name + '")';
    }
    case 'pet_edit': {
      const p = botFindPet_(it.petId);
      if (!p) throw new Error('ไม่พบสัตว์ตัวนี้แล้ว');
      const isCare = it.field.indexOf('c_') === 0, key = isCare ? it.field.slice(2) : it.field;
      const old = isCare ? toText_((p.careDetail || {})[key]) : toText_(key === 'note' ? p.sheetNote : p[key]);
      botWritePetField_(p, it.field, it.value);
      botSetUndo_(uid, { kind: 'petField', id: p.id, field: it.field, value: old, label: 'แก้ข้อมูล ' + p.name });
      return 'แก้ ' + (isCare ? BOT_CARE_LABELS_[key] : BOT_PET_FIELDS_[key]) + ' ของ ' + p.name + ' แล้ว ✅';
    }
    case 'poker_add': {
      const sh = getPokerSheet_();
      const startRow = sh.getLastRow() + 1;
      addPokerBatchResults({ date: it.date, rows: it.rows, rakeChips: it.rake, rakeNote: 'Tama Bot' });
      botSetUndo_(uid, { kind: 'poker', startRow: startRow, count: it.rows.length, date: it.date, rake: it.rake, label: 'บันทึกโป๊กเกอร์ ' + it.date });
      return 'บันทึกผลโป๊กเกอร์ ' + it.date + ' (' + it.rows.length + ' คน) แล้ว ✅';
    }
  }
  throw new Error('ไม่รู้จักคำสั่ง');
}

// แก้สัตว์ทีละช่อง: ส่งค่าเดิมของช่องอื่นไปด้วย (updateAnimal เขียนทุกช่องหลัก)
function botWritePetField_(p, field, value) {
  const isCare = field.indexOf('c_') === 0, key = isCare ? field.slice(2) : field;
  const data = { id: p.id, name: p.name, category: p.category, owner: p.owner, location: p.location, room: p.room, careDetail: {} };
  if (isCare) data.careDetail[key] = value;
  else if (key === 'note') data.note = value;
  else data[key] = value;
  if (!data.name) throw new Error('ชื่อสัตว์ต้องไม่ว่าง');
  updateAnimal(data);
}

function botUndo_(uid, st) {
  const u = botGetUndo_(uid);
  botClear_(st);
  if (!u) return botText_('ไม่มีอะไรให้ย้อนครับ');
  switch (u.kind) {
    case 'product': updateProduct(u.before); break;
    case 'deleteProduct': deleteProduct(u.id); break;
    case 'restoreProduct': botRestoreProductRow_(u.row); break;
    case 'picture': botSetProductPicture_(u.id, u.before); break;
    case 'deleteJob': deleteJob(u.jobId, u.petId); break;
    case 'deletePet': botDeletePet_(u.id); break;
    case 'petField': botWritePetField_(botFindPet_(u.id), u.field, u.value); break;
    case 'poker': botUndoPoker_(u); break;
    default: return botText_('ย้อนรายการนี้ไม่ได้ครับ');
  }
  CacheService.getScriptCache().remove('botundo_' + uid);
  return botText_('ย้อน "' + u.label + '" แล้ว ↩️');
}

// ---------- ตัวช่วยเขียนชีตที่ Code.gs ไม่มี ----------
function botProductRow_(id) {
  const sh = ss_().getSheetByName(CONFIG.SHEETS.PRODUCTS);
  const row = findRowById_(sh, id, 1);
  return row ? sh.getRange(row, 1, 1, 10).getValues()[0].map(v => v instanceof Date ? fmtDate_(v) : v) : null;
}
function botRestoreProductRow_(vals) {
  if (!vals) throw new Error('ไม่มีข้อมูลเดิมให้คืน');
  withLock_(() => { ss_().getSheetByName(CONFIG.SHEETS.PRODUCTS).appendRow(vals); SpreadsheetApp.flush(); invalidate_(['products', 'summary']); });
}
function botProductPicture_(id) {
  const sh = ss_().getSheetByName(CONFIG.SHEETS.PRODUCTS);
  const row = findRowById_(sh, id, 1);
  return row ? toText_(sh.getRange(row, 3).getValue()) : '';
}
function botSetProductPicture_(id, path) {
  withLock_(() => {
    const sh = ss_().getSheetByName(CONFIG.SHEETS.PRODUCTS);
    const row = findRowById_(sh, id, 1);
    if (!row) throw new Error('ไม่พบสินค้า ID: ' + id);
    sh.getRange(row, 3).setValue(path);
    SpreadsheetApp.flush();
    invalidate_(['products']);
  });
}
// ใช้รูปที่ส่งมาทาง LINE: เปลี่ยนชื่อไฟล์เป็นแบบเดียวกับแอป "<ProductID>.Picture.<เวลา>.jpg"
function botAttachPhoto_(productId, fileId) {
  if (!fileId) return;
  const file = DriveApp.getFileById(fileId);
  try { file.setName(productId + '.Picture.' + Date.now() + '.jpg'); } catch (e) {}
  botSetProductPicture_(productId, 'https://lh3.googleusercontent.com/d/' + fileId);
}
function botDeletePet_(id) {
  withLock_(() => {
    const ss = ss_();
    const sh = ss.getSheetByName(CONFIG.SHEETS.PETS) || ss.getSheetByName('Animals');
    const row = findRowById_(sh, id, 1);
    if (row) sh.deleteRow(row);
    const care = ss.getSheetByName(CONFIG.SHEETS.CARE_LOG);
    const crow = care ? findRowById_(care, id, 2) : 0;
    if (crow) care.deleteRow(crow);
    SpreadsheetApp.flush();
    invalidate_(['pets', 'rooms']);
  });
}
function botUndoPoker_(u) {
  withLock_(() => {
    const sh = getPokerSheet_();
    const rows = sh.getRange(u.startRow, 1, u.count, 1).getValues();
    if (rows.some(r => fmtDate_(r[0]) !== u.date)) throw new Error('ผลโป๊กเกอร์ถูกแก้ไปแล้ว ย้อนอัตโนมัติไม่ได้ — ลบในชีตเอง');
    for (let i = u.count - 1; i >= 0; i--) sh.deleteRow(u.startRow + i);
    if (u.rake) {
      const rs = getPokerRakeSheet_();
      const last = rs.getLastRow();
      if (last >= 2 && fmtDate_(rs.getRange(last, 1).getValue()) === u.date && toText_(rs.getRange(last, 4).getValue()) === 'Tama Bot') rs.deleteRow(last);
    }
    SpreadsheetApp.flush();
    invalidate_(['poker']);
  });
}

// ---------- ข้อความ LINE ----------
function botMoney_(n) { return '$' + (Math.round((Number(n) || 0) * 100) / 100).toFixed(2); }

function botQuick_(buttons) {
  if (!buttons || !buttons.length) return undefined;
  return { items: buttons.slice(0, 13).map(b => ({ type: 'action', action: { type: 'postback', label: String(b[0]).substring(0, 20), data: b[1], displayText: String(b[0]).substring(0, 300) } })) };
}

function botText_(text, buttons) {
  const m = { type: 'text', text: String(text).substring(0, 5000) };
  const q = botQuick_(buttons);
  if (q) m.quickReply = q;
  return m;
}

function botBubble_(title, lines, buttons, image) {
  const b = {
    type: 'bubble', size: 'kilo',
    body: { type: 'box', layout: 'vertical', spacing: 'sm', contents: [{ type: 'text', text: String(title).substring(0, 120), weight: 'bold', size: 'md', wrap: true }]
      .concat((lines || []).filter(l => l !== '').map(l => ({ type: 'text', text: String(l).substring(0, 300), size: 'sm', color: '#555555', wrap: true }))) }
  };
  if (image && /^https:\/\//.test(image)) b.hero = { type: 'image', url: image, size: 'full', aspectRatio: '20:13', aspectMode: 'cover' };
  if (buttons && buttons.length) {
    b.footer = { type: 'box', layout: 'vertical', spacing: 'sm', contents: buttons.map((x, i) => ({ type: 'button', height: 'sm',
      style: i === 0 ? 'primary' : 'secondary', color: i === 0 ? '#4f46e5' : undefined,
      action: { type: 'postback', label: String(x[0]).substring(0, 20), data: x[1], displayText: String(x[0]).substring(0, 300) } })) };
  }
  return b;
}

function botCard_(title, lines, buttons, image) {
  return { type: 'flex', altText: String(title).substring(0, 380), contents: botBubble_(title, lines, buttons, image) };
}
function botCarousel_(alt, bubbles) {
  return { type: 'flex', altText: String(alt).substring(0, 380), contents: { type: 'carousel', contents: bubbles.slice(0, 12) } };
}

function botHelp_() {
  return botText_('Tama Bot ทำอะไรได้บ้าง 🐾\n' +
    '🛍️ สินค้า\n• grill ขายแล้ว 50 (เมื่อวาน)\n• เพิ่มของ โต๊ะไม้ ทุน 10 (หรือส่งรูปมาก่อน)\n• ลงขาย grill 80\n• แก้ชื่อ/ทุน/รูป ของ grill · ลบ grill\n• อะไรยังไม่ขาย · ของค้างเกิน 30 วัน · เก็บกวาด\n' +
    '🐱 Pet Sitter\n• Mochi boarding BR1 27-29 ธ.ค. 14:00-11:00 120\n• งานวันนี้ · งานสัปดาห์นี้\n• ข้อมูล Mochi · เพิ่มสัตว์ · แก้ข้อมูล Mochi\n' +
    '♠️ โป๊กเกอร์\n• เอ 100 ได้ 150, บี 100 ได้ 50, rake 20\n• ผลโป๊กเกอร์เดือนนี้\n' +
    '📊 กำไรเดือนนี้ · กำไรปีนี้\n\nทุกครั้งก่อนบันทึกจะถามยืนยัน · พิมพ์ "ยกเลิกล่าสุด" เพื่อย้อน · "ยกเลิก" เพื่อหยุดสิ่งที่ค้างอยู่');
}

// ---------- LINE API ----------
function botLineCall_(method, url, payload) {
  const token = botLineToken_();
  if (!token) throw new Error('ยังไม่ได้ใส่ LINE_CHANNEL_TOKEN ใน Script Properties');
  const opt = { method: method, muteHttpExceptions: true, headers: { Authorization: 'Bearer ' + token } };
  if (payload) { opt.contentType = 'application/json'; opt.payload = JSON.stringify(payload); }
  const res = UrlFetchApp.fetch(url, opt);
  const code = res.getResponseCode();
  if (code !== 200) { console.error('LINE ' + code + ' ' + res.getContentText()); throw new Error('LINE ' + code); }
  const t = res.getContentText();
  return t ? JSON.parse(t) : {};
}

function botReply_(replyToken, messages) {
  try { botLineCall_('post', 'https://api.line.me/v2/bot/message/reply', { replyToken: replyToken, messages: messages }); }
  catch (e) { console.error('reply failed', e && e.message); }
}

function botLineContent_(messageId) {
  const token = botLineToken_();
  const res = UrlFetchApp.fetch('https://api-data.line.me/v2/bot/message/' + encodeURIComponent(messageId) + '/content',
    { muteHttpExceptions: true, headers: { Authorization: 'Bearer ' + token } });
  if (res.getResponseCode() !== 200) throw new Error('โหลดรูปจาก LINE ไม่ได้ (' + res.getResponseCode() + ')');
  return res.getBlob();
}
