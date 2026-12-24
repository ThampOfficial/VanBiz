// tailwind.css ต้องตรงกับ class ที่ใช้ใน index.html ตอนนี้ และ index.html ต้องโหลดไฟล์รุ่นนี้ (?v=)
// ถ้าไม่ผ่าน: npm install (ครั้งแรก) แล้ว npm run build:css
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { build, versionOf } = require('../scripts/build-css.js');

const root = path.join(__dirname, '..');
const fresh = build(path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'vanbiz-css-')), 'tailwind.css'));
const committed = fs.readFileSync(path.join(root, 'tailwind.css'), 'utf8');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');

let failed = 0, total = 0;
function check(name, fn) {
  total++;
  try { fn(); console.log('PASS  ' + name); }
  catch (e) { failed++; console.log('FAIL  ' + name + '\n      ' + String(e.message).split('\n')[0]); }
}

check('tailwind.css has exactly the classes index.html uses', () =>
  assert.ok(fresh === committed, 'tailwind.css is out of date — run: npm run build:css'));
check('index.html loads this version of tailwind.css', () =>
  assert.ok(html.includes('tailwind.css?v=' + versionOf(committed) + '"'), 'index.html points at another tailwind.css version — run: npm run build:css'));

console.log('\n' + (total - failed) + '/' + total + ' passed');
process.exit(failed ? 1 : 0);
