// Tama Bot tests (apps-script/Bot.gs), run with:  node tests/bot.test.js
// Uses the Apps Script stand-ins from server.test.js; LINE and Gemini are faked.
// All data here is made up (the repo is public).
'use strict';
const fs = require('fs');
const path = require('path');
const assert = require('assert');

const { load, ymd, dayOffset, plain, row, BOT_FILE } = require(require('path').join(__dirname, 'server.test.js'));

const tests = [];
const test = (name, fn) => tests.push({ name, fn });

// ---------- fake LINE + Gemini ----------
const OWNER = 'U_owner_0001', JIW = 'U_jiw_0002', STRANGER = 'U_stranger_9';
const res = (code, body) => ({ getResponseCode: () => code, getContentText: () => body,
  getBlob: () => ({ name: '', setName(n) { this.name = n; return this; }, getBytes: () => 'PHOTO-BYTES', getContentType: () => 'image/jpeg' }) });

function bot(opts) {
  opts = opts || {};
  const props = Object.assign({ LINE_WEBHOOK_SECRET: 'hooksecret', LINE_CHANNEL_TOKEN: 'line-token', GEMINI_API_KEY: 'gem-key',
    BOT_REGISTER_CODE: 'reg12345', BOT_USERS: JSON.stringify([{ id: OWNER, name: 'Owner' }, { id: JIW, name: 'Jiw' }]) }, opts.props || {});
  const g = { map: {}, prompts: [], photoNames: null, photoCalls: [] };
  const replies = [];
  const w = load({ props: props, fetch: (url, o) => {
    if (url.indexOf('https://api.line.me/v2/bot/message/reply') === 0) { replies.push(JSON.parse(o.payload)); return res(200, '{}'); }
    if (url.indexOf('https://api.line.me/v2/bot/profile/') === 0 || url.indexOf('/member/') !== -1) return res(200, JSON.stringify({ displayName: 'New Person' }));
    if (url.indexOf('https://api-data.line.me/') === 0) return res(200, '');
    if (url.indexOf('https://drive.google.com/thumbnail') === 0) {
      g.thumbCalls = (g.thumbCalls || []).concat([{ url, auth: (o.headers || {}).Authorization }]);
      const a = g.thumbReplies ? (g.thumbReplies.shift() || { code: 404 }) : { code: 200 };
      if (a.code !== 200) return { getResponseCode: () => a.code, getContentText: () => '', getBlob: () => null };
      return { getResponseCode: () => 200, getContentText: () => '',
        getBlob: () => ({ name: '', setName(n) { this.name = n; return this; }, getBytes: () => a.bytes || 'SMALL', getContentType: () => a.type || 'image/jpeg' }) };
    }
    if (url.indexOf('https://generativelanguage.googleapis.com/') === 0) {
      if (!o || !o.payload) {   // ListModels
        g.listCalls = (g.listCalls || 0) + 1;
        return g.modelList ? res(200, JSON.stringify({ models: g.modelList })) : res(404, '{}');
      }
      const model = url.split('/models/')[1].split(':')[0];
      g.modelsTried = (g.modelsTried || []).concat(model);
      if ((g.dead || []).indexOf(model) >= 0) return res(404, '{"error":{"code":404}}');
      const parts = JSON.parse(o.payload).contents[0].parts;
      if (parts.some(p => p.inline_data)) {   // photo → name suggestions
        g.photoCalls.push({ parts, url });
        const ans = g.photoReplies ? (g.photoReplies.shift() || { code: 500 }) : (g.photoNames ? { code: 200, text: JSON.stringify({ names: g.photoNames }) } : { code: 500 });
        if (ans.code !== 200) return res(ans.code, '{"error":{}}');
        return res(200, JSON.stringify({ candidates: [{ content: { parts: [{ text: ans.text }] } }] }));
      }
      const prompt = parts[0].text;
      g.prompts.push(prompt);
      const said = prompt.split('\nข้อความ: ').pop();
      if (!(said in g.map)) return res(500, '{}');
      return res(200, JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify(g.map[said]) }] } }] }));
    }
    throw new Error('unexpected fetch ' + url);
  } });
  let seq = 0;
  const send = (ev, uid, group) => {
    ev.source = group ? { type: 'group', groupId: group } : { type: 'user', userId: uid || OWNER };
    if (group && uid !== null) ev.source.userId = uid || OWNER;
    ev.replyToken = 'rt' + (++seq);
    ev.webhookEventId = ev.webhookEventId || 'ev' + seq;
    const before = replies.length;
    w.next();
    const out = w.ctx.doPost({ parameter: { line: opts.secret || 'hooksecret' }, postData: { contents: JSON.stringify({ events: [ev] }) } });
    w.lastOut = out;
    const got = replies.slice(before);
    w.last = got.length ? got[got.length - 1].messages : [];
    return w.last;
  };
  w.g = g;
  w.replies = replies;
  w.say = (text, uid) => send({ type: 'message', message: { type: 'text', id: 'm' + seq, text: text } }, uid);
  w.tapData = (data, uid) => send({ type: 'postback', postback: { data: data } }, uid);
  w.photo = uid => send({ type: 'message', message: { type: 'image', id: 'img' + seq } }, uid);
  w.raw = (ev, uid, group) => send(ev, uid, group);
  // in the LINE group "GROUP1"
  w.gsay = (text, uid) => send({ type: 'message', message: { type: 'text', id: 'm' + seq, text: text } }, uid, 'GROUP1');
  w.gtapData = (data, uid) => send({ type: 'postback', postback: { data: data } }, uid, 'GROUP1');
  w.gtap = (label, uid) => {
    const b = buttons(w.last).filter(x => x.label === label);
    assert.ok(b.length, 'no button "' + label + '" in: ' + JSON.stringify(buttons(w.last).map(x => x.label)));
    return w.gtapData(b[0].data, uid);
  };
  // press a button (quick reply or card button) from the last reply by its label
  w.tap = (label, uid) => {
    const b = buttons(w.last).filter(x => x.label === label);
    assert.ok(b.length, 'no button "' + label + '" in: ' + JSON.stringify(buttons(w.last).map(x => x.label)));
    return w.tapData(b[0].data, uid);
  };
  w.text = () => textOf(w.last);
  return w;
}

function buttons(msgs) {
  const out = [];
  const walk = o => {
    if (!o || typeof o !== 'object') return;
    if (o.type === 'postback' && o.data) out.push({ label: o.label, data: o.data });
    Object.keys(o).forEach(k => walk(o[k]));
  };
  walk(msgs);
  return out;
}
function textOf(msgs) {
  const out = [];
  const walk = o => {
    if (!o || typeof o !== 'object') return;
    if (typeof o.text === 'string') out.push(o.text);
    if (typeof o.altText === 'string') out.push(o.altText);
    Object.keys(o).forEach(k => { if (k !== 'text' && k !== 'altText') walk(o[k]); });
  };
  walk(msgs);
  return out.join('\n');
}
const product = (w, id) => w.sheets.Products.rows.find(r => String(r[0]) === id);
const addProductRow = (w, r) => w.sheets.Products.rows.push(r);
const grills = w => {
  addProductRow(w, ['gril0001', 'Salton smokeless grill', '', '2026-07-14', 0, '', '', '', '', '']);
  addProductRow(w, ['gril0002', 'Indoor Grill', '', '2026-10-01', 0, '', '', '', '', '']);
};
const today = () => ymd(new Date());
const thisMonth = () => today().substring(0, 7);

// ---------- 1. pick the right item ----------
test('two items match: the bot shows both to pick and saves nothing yet', () => {
  const w = bot(); grills(w);
  w.g.map['grill ขายแล้ว 50'] = { intent: 'product_sold', query: 'grill', price: 50 };
  w.say('grill ขายแล้ว 50');
  const t = w.text();
  assert.ok(t.includes('Salton smokeless grill') && t.includes('Indoor Grill'), t);
  assert.strictEqual(buttons(w.last).filter(b => b.label === 'เลือกชิ้นนี้').length, 2);
  assert.strictEqual(product(w, 'gril0001')[7], '');
  assert.strictEqual(product(w, 'gril0002')[7], '');
});

test('the sale is saved only on the picked item, after pressing save', () => {
  const w = bot(); grills(w);
  w.g.map['grill ขายแล้ว 50'] = { intent: 'product_sold', query: 'grill', price: 50 };
  w.say('grill ขายแล้ว 50');
  const pickIndoor = buttons(w.last).find(b => b.label === 'เลือกชิ้นนี้' && b.data.includes('gril0002'));
  w.tapData(pickIndoor.data);
  assert.ok(w.text().includes('Indoor Grill') && w.text().includes('$50.00'), w.text());
  assert.strictEqual(product(w, 'gril0002')[7], '', 'nothing is written before save');
  w.tap('✅ บันทึก');
  assert.strictEqual(product(w, 'gril0002')[7], today());
  assert.strictEqual(product(w, 'gril0002')[8], 50);
  assert.strictEqual(product(w, 'gril0001')[7], '', 'the other grill is untouched');
  assert.strictEqual(product(w, 'gril0001')[8], '');
});

test('typing a number picks that item from the list', () => {
  const w = bot(); grills(w);
  w.g.map['grill ขายแล้ว 50'] = { intent: 'product_sold', query: 'grill', price: 50 };
  w.say('grill ขายแล้ว 50');
  const order = buttons(w.last).filter(b => b.label === 'เลือกชิ้นนี้').map(b => decodeURIComponent(b.data.match(/id=([^&]+)/)[1]));
  w.say('2');
  w.say('ใช่');
  assert.strictEqual(product(w, order[1])[8], 50);
  assert.strictEqual(product(w, order[0])[8], '');
});

test('"ไม่ใช่" keeps searching with a new word, without asking Gemini', () => {
  const w = bot(); grills(w);
  addProductRow(w, ['gril0003', 'BBQ grill pan', '', '2026-11-01', 0, '', '', '', '', '']);
  w.g.map['grill ขายแล้ว 50'] = { intent: 'product_sold', query: 'grill', price: 50 };
  w.say('grill ขายแล้ว 50');
  w.say('ไม่ใช่');
  assert.ok(/ค้นต่อ|พิมพ์/.test(w.text()), w.text());
  const asked = w.g.prompts.length;
  w.say('smokeless');
  assert.strictEqual(w.g.prompts.length, asked, 'search words go straight to the search');
  assert.ok(w.text().includes('Salton smokeless grill') && !w.text().includes('Indoor Grill'), w.text());
  w.tap('✅ บันทึก');
  assert.strictEqual(product(w, 'gril0001')[8], 50);
  assert.strictEqual(product(w, 'gril0002')[8], '');
});

test('the "ไม่ใช่ทั้งหมด" card button also keeps searching', () => {
  const w = bot(); grills(w);
  w.g.map['grill ขายแล้ว 50'] = { intent: 'product_sold', query: 'grill', price: 50 };
  w.say('grill ขายแล้ว 50');
  w.tap('ค้นคำอื่น');
  w.say('indoor');
  w.tap('✅ บันทึก');
  assert.strictEqual(product(w, 'gril0002')[8], 50);
});

test('saying no to a single match keeps searching instead of giving up', () => {
  const w = bot(); grills(w);
  w.g.map['salton ขาย 30'] = { intent: 'product_sold', query: 'salton', price: 30 };
  w.say('salton ขาย 30');
  w.tap('❌ ไม่ใช่');
  w.say('indoor');
  w.tap('✅ บันทึก');
  assert.strictEqual(product(w, 'gril0002')[8], 30);
  assert.strictEqual(product(w, 'gril0001')[8], '');
});

test('no match: the bot offers to add it as a new item and sell it', () => {
  const w = bot();
  w.g.map['kettle ขายแล้ว 12'] = { intent: 'product_sold', query: 'kettle', price: 12 };
  w.say('kettle ขายแล้ว 12');
  assert.ok(w.text().includes('ไม่เจอ'), w.text());
  w.tap('เพิ่มใหม่แล้วขาย');
  const n = w.sheets.Products.rows.length;
  w.tap('✅ บันทึก');
  const added = w.sheets.Products.rows[n];
  assert.strictEqual(added[1], 'kettle');
  assert.strictEqual(added[8], 12);
});

test('a missing price is asked for before the confirm card', () => {
  const w = bot(); grills(w);
  w.g.map['indoor grill ขายแล้ว'] = { intent: 'product_sold', query: 'indoor grill' };
  w.say('indoor grill ขายแล้ว');
  assert.ok(w.text().includes('ราคา'), w.text());
  w.say('45');
  w.tap('✅ บันทึก');
  assert.strictEqual(product(w, 'gril0002')[8], 45);
});

// ---------- 2. duplicates and undo ----------
test('adding an item with a similar name asks first and adds nothing', () => {
  const w = bot(); grills(w);
  w.g.map['เพิ่มของ grill ทุน 5'] = { intent: 'product_add', name: 'grill', cost: 5 };
  const n = w.sheets.Products.rows.length;
  w.say('เพิ่มของ grill ทุน 5');
  assert.ok(w.text().includes('ชื่อคล้าย') && w.text().includes('Indoor Grill'), w.text());
  assert.strictEqual(w.sheets.Products.rows.length, n);
  w.tap('ชิ้นนี้แหละ');
  assert.strictEqual(w.sheets.Products.rows.length, n);
});

test('"different item" then save adds it once', () => {
  const w = bot(); grills(w);
  w.g.map['เพิ่มของ grill ทุน 5'] = { intent: 'product_add', name: 'grill', cost: 5 };
  const n = w.sheets.Products.rows.length;
  w.say('เพิ่มของ grill ทุน 5');
  w.tap('เพิ่มเป็นของใหม่');
  assert.strictEqual(w.sheets.Products.rows.length, n, 'still waiting for confirm');
  w.tap('✅ บันทึก');
  assert.strictEqual(w.sheets.Products.rows.length, n + 1);
  assert.strictEqual(w.sheets.Products.rows[n][1], 'grill');
  assert.strictEqual(w.sheets.Products.rows[n][4], 5);
});

test('a new name with nothing similar goes straight to the confirm card', () => {
  const w = bot();
  w.g.map['เพิ่มของ โต๊ะไม้'] = { intent: 'product_add', name: 'โต๊ะไม้', cost: 0 };
  w.say('เพิ่มของ โต๊ะไม้');
  assert.ok(buttons(w.last).some(b => b.label === '✅ บันทึก'), w.text());
});

test('"ยกเลิกล่าสุด" undoes a sale', () => {
  const w = bot(); grills(w);
  w.g.map['indoor ขายแล้ว 50'] = { intent: 'product_sold', query: 'indoor', price: 50 };
  const before = product(w, 'gril0002').slice();
  w.say('indoor ขายแล้ว 50');
  w.tap('✅ บันทึก');
  w.say('ยกเลิกล่าสุด');
  assert.strictEqual(product(w, 'gril0002')[7], '');
  assert.strictEqual(product(w, 'gril0002')[8], '');
  assert.strictEqual(product(w, 'gril0002')[1], before[1]);
});

test('"ยกเลิกล่าสุด" undoes an add', () => {
  const w = bot();
  w.g.map['เพิ่มของ โต๊ะไม้'] = { intent: 'product_add', name: 'โต๊ะไม้', cost: 0 };
  const n = w.sheets.Products.rows.length;
  w.say('เพิ่มของ โต๊ะไม้');
  w.tap('✅ บันทึก');
  assert.strictEqual(w.sheets.Products.rows.length, n + 1);
  w.say('ยกเลิกล่าสุด');
  assert.strictEqual(w.sheets.Products.rows.length, n);
});

test('"ยกเลิกล่าสุด" brings back a deleted item with the same ID', () => {
  const w = bot(); grills(w);
  w.g.map['ลบ indoor grill'] = { intent: 'product_delete', query: 'indoor grill' };
  w.say('ลบ indoor grill');
  assert.ok(product(w, 'gril0002'), 'not deleted before confirm');
  w.tap('✅ บันทึก');
  assert.ok(!product(w, 'gril0002'));
  w.say('ยกเลิกล่าสุด');
  assert.strictEqual(product(w, 'gril0002')[1], 'Indoor Grill');
});

test('undo with nothing to undo says so', () => {
  const w = bot();
  w.say('ยกเลิกล่าสุด');
  assert.ok(w.text().includes('ไม่มีอะไรให้ย้อน'), w.text());
});

// ---------- 3. Boarding rooms ----------
const kumoInBR1 = w => w.ctx.saveJob({ petId: 'cccc3333', serviceType: 'Boarding', room: 'BR1', startDate: dayOffset(5), checkInTime: '14:00',
  endDate: dayOffset(8), checkOutTime: '11:00', price: 100 });

test('a Boarding that clashes with another household is refused before any card', () => {
  const w = bot(); kumoInBR1(w);
  const msg = 'mochi boarding BR1';
  w.g.map[msg] = { intent: 'job_add', pet: 'Mochi', type: 'Boarding', room: 'BR1', startDate: dayOffset(6), endDate: dayOffset(7), price: 80 };
  const n = w.sheets.Jobs.rows.length;
  w.say(msg);
  assert.ok(w.text().includes('จองห้องไม่ได้'), w.text());
  assert.ok(/BR2/.test(w.text()), 'suggests free rooms: ' + w.text());
  assert.ok(!buttons(w.last).some(b => b.label === '✅ บันทึก'));
  assert.strictEqual(w.sheets.Jobs.rows.length, n);
});

test('a free room books after confirm and shows in the app room schedule', () => {
  const w = bot(); kumoInBR1(w);
  const msg = 'mochi boarding BR2';
  w.g.map[msg] = { intent: 'job_add', pet: 'Mochi', type: 'Boarding', room: 'BR2', startDate: dayOffset(6), checkIn: '15:00', endDate: dayOffset(7), checkOut: '10:00', price: 80 };
  const n = w.sheets.Jobs.rows.length;
  w.say(msg);
  assert.strictEqual(w.sheets.Jobs.rows.length, n, 'nothing saved before confirm');
  w.tap('✅ บันทึก');
  assert.strictEqual(w.sheets.Jobs.rows.length, n + 1);
  w.next();
  const b = plain(w.ctx.getRooms()).bookings.find(x => x.petId === 'aaaa1111' && x.room === 'BR2');
  assert.deepStrictEqual([b.room, b.startDate, b.startTime, b.endDate, b.endTime], ['BR2', dayOffset(6), '15:00', dayOffset(7), '10:00']);
  w.say('ยกเลิกล่าสุด');
  assert.strictEqual(w.sheets.Jobs.rows.length, n, 'undo removes the job');
});

test('Boarding without a room: the bot offers only free rooms', () => {
  const w = bot(); kumoInBR1(w);
  const msg = 'mochi boarding';
  w.g.map[msg] = { intent: 'job_add', pet: 'Mochi', type: 'Boarding', startDate: dayOffset(6), endDate: dayOffset(7), price: 80 };
  w.say(msg);
  const labels = buttons(w.last).map(b => b.label);
  assert.ok(labels.includes('BR2'), labels.join(','));
  assert.ok(!labels.includes('BR1'), 'BR1 is taken: ' + labels.join(','));
  w.tap('BR2');
  w.tap('✅ บันทึก');
  assert.strictEqual(String(w.sheets.Jobs.rows[w.sheets.Jobs.rows.length - 1][12]), 'BR2');
});

test('two pets with similar names: pick one before adding a job', () => {
  const w = bot();
  w.sheets['Animals Lover'].rows.push(['dddd4444', 'Mochi Jr', 'Cat', '', 'Dee', '', '', '']);
  w.g.map['mochi dropin'] = { intent: 'job_add', pet: 'mochi', type: 'Dropin Visit', startDate: dayOffset(2), price: 25 };
  w.say('mochi dropin');
  assert.ok(w.text().includes('Mochi Jr') && w.text().includes('Ann'), w.text());
  const pick = buttons(w.last).find(b => b.label === 'ตัวนี้' && b.data.includes('dddd4444'));
  w.tapData(pick.data);
  w.tap('✅ บันทึก');
  assert.strictEqual(w.sheets.Jobs.rows[w.sheets.Jobs.rows.length - 1][1], 'dddd4444');
});

test('jobs today lists the pets with work today', () => {
  const w = bot();
  w.ctx.saveJob({ petId: 'bbbb2222', serviceType: 'Dropin Visit', startDate: today(), endDate: today(), price: 20 });
  w.g.map['งานวันนี้'] = { intent: 'jobs_view', range: 'today' };
  w.say('งานวันนี้');
  assert.ok(w.text().includes('Tofu') && !w.text().includes('Mochi'), w.text());
});

// ---------- 4. poker and profit ----------
test('poker results from one message are saved after confirm', () => {
  const w = bot();
  const msg = 'เอ 100 ได้ 150, บี 100 ได้ 30, rake 20';
  w.g.map[msg] = { intent: 'poker_add', date: '2026-12-20', rows: [{ player: 'เอ', buyin: 100, cashedOut: 150 }, { player: 'บี', buyin: 100, cashedOut: 30 }], rake: 20 };
  w.say(msg);
  assert.ok(w.text().includes('ยอดชิปตรงกัน'), w.text());
  assert.strictEqual(w.sheets.Poker.rows.length, 1);
  w.tap('✅ บันทึก');
  assert.deepStrictEqual(plain(w.sheets.Poker.rows.slice(1)), [
    ['2026-12-20', '1', 'เอ', 100, 150, 50, 0.5],
    ['2026-12-20', '1', 'บี', 100, 30, -70, -0.7]
  ]);
  assert.deepStrictEqual(plain(w.sheets.Poker_HouseRake.rows[1].slice(0, 3)), ['2026-12-20', '1', 20]);
  w.say('ยกเลิกล่าสุด');
  assert.strictEqual(w.sheets.Poker.rows.length, 1, 'undo removes the rows');
  assert.strictEqual(w.sheets.Poker_HouseRake.rows.length, 1);
});

test('unbalanced poker chips are flagged on the card', () => {
  const w = bot();
  w.g.map['poker x'] = { intent: 'poker_add', rows: [{ player: 'A', buyin: 100, cashedOut: 150 }] };
  w.say('poker x');
  assert.ok(w.text().includes('ไม่ตรงกัน'), w.text());
});

test('profit this month matches the app (earned pet work + product profit, not booked-ahead)', () => {
  const w = bot();
  addProductRow(w, ['sold0001', 'Lamp', '', thisMonth() + '-01', 10, '', '', today(), 50, '']);   // +40
  w.ctx.saveJob({ petId: 'bbbb2222', serviceType: 'Dropin Visit', startDate: today(), endDate: today(), price: 30 });  // +30 earned
  const later = dayOffset(1);
  if (later.substring(0, 7) === thisMonth()) w.ctx.saveJob({ petId: 'bbbb2222', serviceType: 'Dropin Visit', startDate: later, endDate: later, price: 99 }); // booked
  w.g.map['กำไรเดือนนี้'] = { intent: 'income', period: 'this_month' };
  w.say('กำไรเดือนนี้');
  assert.ok(w.text().includes('$70.00'), w.text());
  // same formula as the dashboard card "ได้แล้วเดือนนี้"
  w.next();
  const m = plain(w.ctx.getRevenueSummary(true)).monthlyData[thisMonth()];
  assert.strictEqual(m.PetProfit - m.PetBooked + m.ProductProfit, 70);
});

// ---------- 5. who can use it, confirm first ----------
test('a stranger can do nothing (no Gemini call, no change)', () => {
  const w = bot(); grills(w);
  w.g.map['grill ขายแล้ว 50'] = { intent: 'product_sold', query: 'grill', price: 50 };
  w.say('grill ขายแล้ว 50', STRANGER);
  assert.ok(w.text().includes('เฉพาะเจ้าของ'), w.text());
  assert.strictEqual(w.g.prompts.length, 0);
  w.tapData('a=ok', STRANGER);
  w.say('ยกเลิกล่าสุด', STRANGER);
  assert.strictEqual(product(w, 'gril0001')[8], '');
  assert.strictEqual(product(w, 'gril0002')[8], '');
});

test('a stranger pressing buttons copied from the owner changes nothing', () => {
  const w = bot(); grills(w);
  w.g.map['indoor ขายแล้ว 50'] = { intent: 'product_sold', query: 'indoor', price: 50 };
  w.say('indoor ขายแล้ว 50');
  const ok = buttons(w.last).find(b => b.label === '✅ บันทึก');
  w.tapData(ok.data, STRANGER);
  assert.strictEqual(product(w, 'gril0002')[8], '');
});

test('the second registered user (จิ๋ว) can use the bot', () => {
  const w = bot(); grills(w);
  w.g.map['indoor ขายแล้ว 50'] = { intent: 'product_sold', query: 'indoor', price: 50 };
  w.say('indoor ขายแล้ว 50', JIW);
  w.tap('✅ บันทึก', JIW);
  assert.strictEqual(product(w, 'gril0002')[8], 50);
});

test('registration: wrong code refused, right code works until 2 people are registered', () => {
  const w = bot({ props: { BOT_USERS: JSON.stringify([{ id: OWNER, name: 'Owner' }]) } });
  w.say('ลงทะเบียน wrongcode', STRANGER);
  assert.ok(w.text().includes('ไม่ถูกต้อง'));
  w.say('ลงทะเบียน reg12345', JIW);
  assert.ok(w.text().includes('ลงทะเบียนเรียบร้อย'), w.text());
  assert.strictEqual(JSON.parse(w.props.BOT_USERS).length, 2);
  w.say('ลงทะเบียน reg12345', STRANGER);
  assert.ok(w.text().includes('ครบ'), w.text());
  assert.strictEqual(JSON.parse(w.props.BOT_USERS).length, 2);
});

test('registration accepts the code without a space, in capitals, or with extra words', () => {
  ['ลงทะเบียนreg12345', 'ลงทะเบียน REG12345', 'ลงทะเบียน\u200B reg12345 ครับ', 'register reg12345'].forEach(msg => {
    const w = bot({ props: { BOT_USERS: '[]' } });
    w.gsay(msg, JIW);
    assert.ok(w.text().includes('ลงทะเบียนเรียบร้อย'), msg + ' → ' + w.text());
  });
});

test('a stranger in a 1:1 chat is told how to register', () => {
  const w = bot();
  w.say('hello', STRANGER);
  assert.ok(w.text().includes('เฉพาะเจ้าของ') && w.text().includes('ลงทะเบียน'), w.text());
});

test('too many wrong registration codes lock the person out', () => {
  const w = bot({ props: { BOT_USERS: '[]' } });
  for (let i = 0; i < 5; i++) w.say('ลงทะเบียน nope' + i, STRANGER);
  w.say('ลงทะเบียน reg12345', STRANGER);
  assert.ok(w.text().includes('หลายครั้ง'), w.text());
  assert.strictEqual(JSON.parse(w.props.BOT_USERS).length, 0);
});

test('a webhook call with the wrong secret does nothing', () => {
  const w = bot({ secret: 'guess' }); grills(w);
  w.g.map['indoor ขายแล้ว 50'] = { intent: 'product_sold', query: 'indoor', price: 50 };
  w.say('indoor ขายแล้ว 50');
  assert.strictEqual(w.replies.length, 0);
  assert.strictEqual(w.lastOut.getContent(), 'forbidden');
});

test('the same LINE event delivered twice is handled once', () => {
  const w = bot(); grills(w);
  w.g.map['indoor ขายแล้ว 50'] = { intent: 'product_sold', query: 'indoor', price: 50 };
  w.say('indoor ขายแล้ว 50');
  const ok = buttons(w.last).find(b => b.label === '✅ บันทึก');
  w.raw({ type: 'postback', postback: { data: ok.data }, webhookEventId: 'dup1' });
  w.next();
  const n = w.replies.length;
  w.raw({ type: 'postback', postback: { data: ok.data }, webhookEventId: 'dup1' });
  assert.strictEqual(w.replies.length, n, 'second delivery gets no reply');
});

test('a button from an older card is refused (it would act on something else)', () => {
  const w = bot(); grills(w);
  w.g.map['indoor ขายแล้ว 50'] = { intent: 'product_sold', query: 'indoor', price: 50 };
  w.g.map['salton ขายแล้ว 9'] = { intent: 'product_sold', query: 'salton', price: 9 };
  w.say('indoor ขายแล้ว 50');
  const oldOk = buttons(w.last).find(b => b.label === '✅ บันทึก');
  w.say('salton ขายแล้ว 9');
  w.tapData(oldOk.data);
  assert.ok(w.text().includes('หมดอายุ'), w.text());
  assert.strictEqual(product(w, 'gril0001')[8], '');
  assert.strictEqual(product(w, 'gril0002')[8], '');
});

test('every kind of change shows a confirm card first', () => {
  const flows = [
    ['ลงขาย indoor 80', { intent: 'product_listed', query: 'indoor', price: 80 }],
    ['แก้ชื่อ indoor', { intent: 'product_edit', query: 'indoor', field: 'name', value: 'Indoor Grill XL' }],
    ['แก้ทุน indoor', { intent: 'product_edit', query: 'indoor', field: 'cost', value: 7 }],
    ['ลบ salton', { intent: 'product_delete', query: 'salton' }]
  ];
  flows.forEach(([msg, it]) => {
    const w = bot(); grills(w);
    w.g.map[msg] = it;
    const snap = JSON.stringify(w.sheets.Products.rows);
    w.say(msg);
    assert.ok(buttons(w.last).some(b => b.label === '✅ บันทึก'), msg + ': ' + w.text());
    assert.strictEqual(JSON.stringify(w.sheets.Products.rows), snap, msg + ' wrote before confirm');
    w.tap('✅ บันทึก');
    assert.notStrictEqual(JSON.stringify(w.sheets.Products.rows), snap, msg + ' did not save');
  });
});

test('listing an item saves the post date and price', () => {
  const w = bot(); grills(w);
  w.g.map['ลงขาย indoor 80'] = { intent: 'product_listed', query: 'indoor', price: 80, date: '2026-12-20' };
  w.say('ลงขาย indoor 80');
  w.tap('✅ บันทึก');
  assert.deepStrictEqual(product(w, 'gril0002').slice(5, 7), ['2026-12-20', 80]);
});

// ---------- 6. secrets and privacy ----------
const SECRETS = ['Buzz 1111', 'lockbox 0000', '100 Fake St', 'Lockbox 1234', 'Gate code 4321', '7 Sample Rd', '9 Hidden Ave', 'box 9999'];

test('Gemini never receives addresses or door codes, even while adding or editing a pet', () => {
  const w = bot();
  w.g.map['ข้อมูล mochi'] = { intent: 'pet_info', pet: 'mochi' };
  w.say('ข้อมูล mochi');
  assert.ok(w.text().includes('Lockbox 1234'), 'the owner sees the care info in LINE');
  w.g.map['เพิ่มสัตว์'] = { intent: 'pet_add' };
  w.say('เพิ่มสัตว์');
  w.say('Pixel');
  w.tap('Cat');
  w.say('Eve');
  w.say('9 Hidden Ave');
  w.tap('ข้าม');
  w.say('box 9999');
  w.tap('✅ บันทึก');
  const added = w.sheets['Animals Lover'].rows.find(r => r[1] === 'Pixel');
  assert.deepStrictEqual([added[2], added[4], added[5], added[7]], ['Cat', 'Eve', '9 Hidden Ave', 'box 9999']);
  w.g.map['แก้ข้อมูล kumo'] = { intent: 'pet_edit', pet: 'kumo' };
  w.say('แก้ข้อมูล kumo');
  w.tap('คืนกุญแจ');
  w.say('Lockbox 1234 behind the plant');
  w.tap('✅ บันทึก');
  const all = w.g.prompts.join('\n');
  SECRETS.forEach(s => assert.ok(!all.includes(s), 'Gemini saw: ' + s));
  assert.strictEqual(w.g.prompts.length, 3, 'only the 3 commands went to Gemini');
});

test('editing a pet care field saves it, and undo puts the old value back', () => {
  const w = bot();
  w.g.map['แก้ข้อมูล mochi'] = { intent: 'pet_edit', pet: 'mochi' };
  w.say('แก้ข้อมูล mochi');
  w.tap('ที่ซ่อน');
  assert.ok(w.text().includes('Under bed'), 'shows the current value: ' + w.text());
  w.say('Top of the wardrobe');
  w.tap('✅ บันทึก');
  assert.strictEqual(row(w, 'PetCareLog', 'log00001')[21], 'Top of the wardrobe');
  w.say('ยกเลิกล่าสุด');
  assert.strictEqual(row(w, 'PetCareLog', 'log00001')[21], 'Under bed');
});

test('editing a pet owner keeps the other fields', () => {
  const w = bot();
  w.g.map['แก้ข้อมูล tofu'] = { intent: 'pet_edit', pet: 'tofu' };
  w.say('แก้ข้อมูล tofu');
  w.tap('เจ้าของ');
  w.say('Benny');
  w.tap('✅ บันทึก');
  assert.deepStrictEqual(row(w, 'Animals Lover', 'bbbb2222').slice(1, 7), ['Tofu', '', '', 'Benny', '', '12 Test Ave']);
});

test('no secrets in the bot code: tokens and keys only come from Script Properties', () => {
  const src = fs.readFileSync(BOT_FILE, 'utf8');
  assert.ok(!/Bearer\s+[A-Za-z0-9+/=]{20,}/.test(src), 'a LINE token is written in the code');
  assert.ok(!/AIza[0-9A-Za-z_-]{20,}/.test(src), 'a Gemini key is written in the code');
  assert.ok(/getProperty\('LINE_CHANNEL_TOKEN'\)/.test(src) && /getProperty\('GEMINI_API_KEY'\)/.test(src));
  const w = bot();
  w.g.map['งานวันนี้'] = { intent: 'jobs_view', range: 'today' };
  w.say('งานวันนี้');
  const gem = w.net.calls.find(c => c.url.indexOf('generativelanguage') !== -1);
  assert.ok(gem && !gem.url.includes('gem-key'), 'the Gemini key goes in a header, not the URL');
  assert.strictEqual(gem.opts.headers['x-goog-api-key'], 'gem-key');
});

test('a token pasted with spaces or a line break still works', () => {
  const w = bot({ props: { LINE_CHANNEL_TOKEN: '  line-\ntoken \n' } });
  w.g.map['งานวันนี้'] = { intent: 'jobs_view', range: 'today' };
  w.say('งานวันนี้');
  const reply = w.net.calls.find(c => c.url.indexOf('/message/reply') !== -1);
  assert.strictEqual(reply.opts.headers.Authorization, 'Bearer line-token');
});

// ---------- fallback, photos, cleanup, reports ----------
test('without Gemini the basic commands still work', () => {
  const w = bot({ props: { GEMINI_API_KEY: '' } }); grills(w);
  w.say('indoor ขายแล้ว 50');
  w.tap('✅ บันทึก');
  assert.strictEqual(product(w, 'gril0002')[8], 50);
  assert.strictEqual(w.g.prompts.length, 0);
});

test('when Gemini fails the bot falls back to basic commands', () => {
  const w = bot(); grills(w);   // no answer in the map = Gemini error
  w.say('indoor ขายแล้ว 50');
  w.tap('✅ บันทึก');
  assert.strictEqual(product(w, 'gril0002')[8], 50);
});

test('a photo then a new name adds the item with that photo', () => {
  const w = bot();
  w.photo();
  assert.ok(w.text().includes('พิมพ์ชื่อสินค้าใหม่'), w.text());
  w.say('Desk lamp');
  w.tap('✅ บันทึก');
  const added = w.sheets.Products.rows.find(r => r[1] === 'Desk lamp');
  assert.ok(/^https:\/\/lh3\.googleusercontent\.com\/d\/NEWFILE/.test(added[2]), added[2]);
  assert.ok(w.stats.renamed.some(([, n]) => n.indexOf(added[0] + '.Picture.') === 0), 'photo renamed like the app does');
});

test('a photo gets name suggestions from Gemini; tapping one adds the item with that name and photo', () => {
  const w = bot();
  w.g.photoNames = ['Indoor Grill', 'Electric Grill', 'Indoor Grill'];
  w.photo();
  assert.strictEqual(w.g.photoCalls.length, 1);
  assert.strictEqual(w.g.photoCalls[0].parts[1].inline_data.data, 'PHOTO-BYTES', 'the photo itself is sent');
  assert.ok(w.text().includes('น่าจะเป็น "Indoor Grill"'), w.text());
  const labels = buttons(w.last).map(b => b.label);
  assert.deepStrictEqual(labels.slice(0, 2), ['Indoor Grill', 'Electric Grill'], 'duplicates removed: ' + labels);
  const n = w.sheets.Products.rows.length;
  w.tap('Electric Grill');
  assert.strictEqual(w.sheets.Products.rows.length, n, 'confirm first');
  w.tap('✅ บันทึก');
  const added = w.sheets.Products.rows.find(r => r[1] === 'Electric Grill');
  assert.ok(added && /^https:\/\/lh3\.googleusercontent\.com\/d\/NEWFILE/.test(added[2]), JSON.stringify(added));
});

test('a suggested name that matches an existing item still asks about duplicates', () => {
  const w = bot(); grills(w);
  w.g.photoNames = ['Indoor Grill'];
  w.photo();
  w.tap('Indoor Grill');
  assert.ok(w.text().includes('ชื่อคล้าย'), w.text());
});

test('when the first Gemini model is over quota another model is tried', () => {
  const w = bot();
  w.g.photoReplies = [{ code: 429 }, { code: 200, text: '{"names":["Canadian Trivia Board Game"]}' }];
  w.photo();
  assert.strictEqual(w.g.photoCalls.length, 2);
  assert.notStrictEqual(w.g.photoCalls[0].url, w.g.photoCalls[1].url, 'a different model');
  assert.ok(w.text().includes('Canadian Trivia Board Game'), w.text());
});

test('names are read from loosely formatted answers', () => {
  const w = bot();
  w.g.photoReplies = [{ code: 200, text: 'Here you go:\n```json\n[{"name":"Board Game"},{"name":"Trivia Game"}]\n```' }];
  w.photo();
  assert.deepStrictEqual(buttons(w.last).map(b => b.label).slice(0, 2), ['Board Game', 'Trivia Game']);
});

test('when every Gemini model fails the reply says why and asks for a name', () => {
  const w = bot();
  w.g.photoReplies = [{ code: 429 }, { code: 429 }, { code: 429 }, { code: 429 }];
  w.photo();
  assert.ok(w.text().includes('AI ดูรูปไม่ได้: Gemini 429'), w.text());
});

test('retired Gemini models (404) are skipped for the newest flash model from ListModels', () => {
  const w = bot();
  w.g.dead = ['gemini-2.5-flash'];
  w.g.modelList = [
    { name: 'models/gemini-2.5-flash', supportedGenerationMethods: ['generateContent'] },
    { name: 'models/gemini-3-flash', supportedGenerationMethods: ['generateContent'] },
    { name: 'models/gemini-3-flash-lite', supportedGenerationMethods: ['generateContent'] },
    { name: 'models/gemini-3-flash-tts', supportedGenerationMethods: ['generateContent'] },
    { name: 'models/text-embedding-9', supportedGenerationMethods: ['embedContent'] }];
  w.g.photoNames = ['Board Game'];
  w.photo();
  assert.strictEqual(w.g.modelsTried[0], 'gemini-3-flash', 'newest full flash first: ' + w.g.modelsTried);
  assert.ok(w.text().includes('Board Game'), w.text());
  // the working model is remembered for the next call
  w.g.modelsTried = [];
  w.photo();
  assert.deepStrictEqual(w.g.modelsTried, ['gemini-3-flash']);
  assert.strictEqual(w.g.listCalls, 1, 'model list is cached');
});

test('text commands still use Gemini when the default model is retired', () => {
  const w = bot(); grills(w);
  w.g.dead = ['gemini-2.5-flash'];
  w.g.map['ของตัวย่างขายไปแล้ว 50'] = { intent: 'product_sold', query: 'grill', price: 50 };
  w.say('ของตัวย่างขายไปแล้ว 50');
  assert.ok(w.g.modelsTried.length >= 2, String(w.g.modelsTried));
  assert.ok(buttons(w.last).length || w.text().includes('grill') || w.text().includes('Grill'), w.text());
});

test('when Gemini cannot name the photo the bot asks for a name', () => {
  const w = bot();
  w.g.photoNames = [];
  w.photo();
  assert.ok(w.text().includes('AI ดูไม่ออก'), w.text());
  w.say('Desk lamp ทุน 7');
  w.tap('✅ บันทึก');
  const added = w.sheets.Products.rows.find(r => r[1] === 'Desk lamp');
  assert.strictEqual(added[4], 7);
});

test('a photo sent to change an existing picture is not sent for naming', () => {
  const w = bot(); grills(w);
  w.g.map['เปลี่ยนรูป indoor'] = { intent: 'product_edit', query: 'indoor', field: 'photo' };
  w.say('เปลี่ยนรูป indoor');
  w.g.photoNames = ['X'];
  w.photo();
  assert.strictEqual(w.g.photoCalls.length, 0);
  w.tap('✅ บันทึก');
  assert.ok(/^https:\/\/lh3\.googleusercontent\.com\/d\/NEWFILE/.test(product(w, 'gril0002')[2]));
});

test('a product photo from LINE is stored as a small copy (about 800px) and the big original is removed', () => {
  const w = bot();
  w.g.photoNames = ['Desk Lamp'];
  w.photo();
  assert.ok(w.g.thumbCalls && /sz=w800/.test(w.g.thumbCalls[0].url), JSON.stringify(w.g.thumbCalls));
  assert.strictEqual(w.g.thumbCalls[0].auth, 'Bearer oauth-token');
  assert.strictEqual(w.stats.trashed.length, 1, 'original removed');
  w.tap('Desk Lamp');
  w.tap('✅ บันทึก');
  const added = w.sheets.Products.rows.find(r => r[1] === 'Desk Lamp');
  const keptId = added[2].split('/d/')[1];
  assert.ok(keptId && w.stats.trashed.indexOf(keptId) < 0, 'the item points at the small copy: ' + added[2]);
});

test('if Drive has no small version yet the bot retries, then keeps the original', () => {
  const w = bot();
  w.g.photoNames = ['Desk Lamp'];
  w.g.thumbReplies = [{ code: 404 }, { code: 404 }, { code: 404 }];
  w.photo();
  assert.strictEqual(w.g.thumbCalls.length, 3);
  assert.strictEqual(w.stats.trashed.length, 0, 'nothing removed');
  assert.ok(w.text().includes('Desk Lamp'), w.text());
});

test('a small copy that is not smaller than the original is not used', () => {
  const w = bot();
  w.g.photoNames = ['Desk Lamp'];
  w.g.thumbReplies = [{ code: 200, bytes: 'A-MUCH-BIGGER-THUMBNAIL-THAN-THE-PHOTO' }];
  w.photo();
  assert.strictEqual(w.stats.trashed.length, 0);
});

test('a photo can replace the picture of an existing item', () => {
  const w = bot(); grills(w);
  w.photo();
  w.tap('เปลี่ยนรูปของเดิม');
  w.say('indoor');
  w.tap('✅ บันทึก');
  assert.ok(/^https:\/\/lh3\.googleusercontent\.com\/d\/NEWFILE/.test(product(w, 'gril0002')[2]));
});

test('clean-up walks through suspected duplicates; "ซ้ำ ลบทิ้ง" deletes after confirm', () => {
  const w = bot();
  addProductRow(w, ['egg00001', 'Egg holder', '', '2026-07-03', 0, '', '', '2026-07-03', 5, '']);
  addProductRow(w, ['egg00002', 'Egg Holder', '', today(), 0, '', '', '', '', '']);
  w.g.map['เก็บกวาด'] = { intent: 'cleanup' };
  w.say('เก็บกวาด');
  assert.ok(w.text().includes('Egg Holder') && w.text().includes('ขายแล้ว $5.00'), w.text());
  w.tap('ซ้ำ ลบทิ้ง');
  assert.ok(product(w, 'egg00002'), 'not deleted before confirm');
  w.tap('✅ บันทึก');
  assert.ok(!product(w, 'egg00002'));
  assert.ok(product(w, 'egg00001'), 'the sold one stays');
});

test('clean-up "ขายแล้ว" asks the price and records the sale', () => {
  const w = bot();
  addProductRow(w, ['old00001', 'Snowshoes', '', '2026-01-02', 0, '', '', '', '', '']);
  w.g.map['เก็บกวาด'] = { intent: 'cleanup' };
  w.say('เก็บกวาด');
  w.tap('ขายแล้ว');
  w.say('20');
  w.tap('✅ บันทึก');
  assert.strictEqual(product(w, 'old00001')[8], 20);
});

test('unsold list and stale list', () => {
  const w = bot(); grills(w);
  w.g.map['อะไรยังไม่ขาย'] = { intent: 'product_report', kind: 'unsold' };
  w.say('อะไรยังไม่ขาย');
  assert.ok(w.text().includes('Indoor Grill') && !w.text().includes('Tent'), w.text());
});

test('"ยกเลิก" clears what was waiting so a later "ใช่" does nothing', () => {
  const w = bot(); grills(w);
  w.g.map['indoor ขายแล้ว 50'] = { intent: 'product_sold', query: 'indoor', price: 50 };
  w.say('indoor ขายแล้ว 50');
  w.say('ยกเลิก');
  w.say('ใช่');
  assert.strictEqual(product(w, 'gril0002')[8], '');
});

// ---------- group chat ----------
test('group: a command works and the other person can press save on the same card', () => {
  const w = bot(); grills(w);
  w.g.map['grill sold 50'] = { intent: 'product_sold', query: 'grill', price: 50 };
  w.gsay('grill sold 50', OWNER);
  const pick = buttons(w.last).find(b => b.label === 'เลือกชิ้นนี้' && b.data.includes('gril0002'));
  w.gtapData(pick.data, JIW);
  w.gtap('✅ บันทึก', JIW);
  assert.strictEqual(product(w, 'gril0002')[8], 50);
  assert.strictEqual(product(w, 'gril0001')[8], '');
});

test('group: "ใช่" typed by the other person confirms', () => {
  const w = bot(); grills(w);
  w.g.map['indoor sold 40'] = { intent: 'product_sold', query: 'indoor', price: 40 };
  w.gsay('indoor sold 40', JIW);
  w.gsay('ใช่', OWNER);
  assert.strictEqual(product(w, 'gril0002')[8], 40);
});

test('group: casual chat gets no reply', () => {
  const w = bot();
  w.g.map['กินข้าวยัง'] = { intent: 'unknown' };
  const n = w.replies.length;
  w.gsay('กินข้าวยัง', JIW);
  w.gsay('ยกเลิก', JIW);
  assert.strictEqual(w.replies.length, n);
});

test('group: someone not registered gets silence and changes nothing', () => {
  const w = bot(); grills(w);
  w.g.map['indoor sold 40'] = { intent: 'product_sold', query: 'indoor', price: 40 };
  const n = w.replies.length;
  w.gsay('indoor sold 40', STRANGER);
  assert.strictEqual(w.replies.length, n, 'no "owner only" message spam in the group');
  assert.strictEqual(w.g.prompts.length, 0);
  w.gsay('indoor sold 40', OWNER);
  const ok = buttons(w.last).find(b => b.label === '✅ บันทึก');
  w.gtapData(ok.data, STRANGER);
  assert.strictEqual(product(w, 'gril0002')[8], '');
});

test('group: a message without a sender ID is ignored', () => {
  const w = bot(); grills(w);
  w.g.map['indoor sold 40'] = { intent: 'product_sold', query: 'indoor', price: 40 };
  const n = w.replies.length;
  w.gsay('indoor sold 40', null);
  assert.strictEqual(w.replies.length, n);
});

test('group: registering without a sender ID (LINE on a computer) explains to use the phone', () => {
  const w = bot({ props: { BOT_USERS: '[]' } });
  w.gsay('ลงทะเบียน reg12345', null);
  assert.ok(w.text().includes('มือถือ'), w.text());
  assert.strictEqual(JSON.parse(w.props.BOT_USERS).length, 0);
});

test('group: registering in the group works', () => {
  const w = bot({ props: { BOT_USERS: JSON.stringify([{ id: OWNER, name: 'Owner' }]) } });
  w.gsay('ลงทะเบียน reg12345', JIW);
  assert.ok(w.text().includes('ลงทะเบียนเรียบร้อย'), w.text());
  assert.ok(w.net.calls.some(c => c.url.indexOf('/v2/bot/group/GROUP1/member/') !== -1), 'name comes from the group member API');
});

test('group: someone already registered typing the register command gets a reply, not silence', () => {
  const w = bot();
  w.gsay('ลงทะเบียน reg12345', OWNER);
  assert.ok(w.text().includes('ลงทะเบียนไว้แล้ว'), w.text());
  assert.strictEqual(w.g.prompts.length, 0);
});

test('group: the bot says hello with the help when added to a group', () => {
  const w = bot();
  w.raw({ type: 'join' }, null, 'GROUP1');
  assert.ok(w.text().includes('Tama Bot ทำอะไรได้บ้าง'), w.text());
});

test('group and 1:1 chats keep separate pending cards', () => {
  const w = bot(); grills(w);
  w.g.map['indoor sold 40'] = { intent: 'product_sold', query: 'indoor', price: 40 };
  w.gsay('indoor sold 40', OWNER);
  w.say('ใช่', OWNER);   // in the 1:1 chat nothing is waiting
  assert.strictEqual(product(w, 'gril0002')[8], '');
  w.gsay('ใช่', OWNER);
  assert.strictEqual(product(w, 'gril0002')[8], 40);
});

// ---------- runner ----------
let failed = 0;
for (const t of tests) {
  try { t.fn(); console.log('PASS  ' + t.name); }
  catch (e) { failed++; console.log('FAIL  ' + t.name + '\n      ' + String(e && e.message || e).split('\n')[0]); }
}
console.log('\n' + (tests.length - failed) + '/' + tests.length + ' passed');
process.exit(failed ? 1 : 0);
