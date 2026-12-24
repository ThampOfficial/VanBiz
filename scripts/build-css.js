// สร้าง tailwind.css จาก class ที่ใช้ใน index.html แล้วเปลี่ยน ?v= ใน index.html ให้มือถือโหลดไฟล์ใหม่
// ใช้: npm install (ครั้งแรกครั้งเดียว) แล้ว npm run build:css — ต้องรันทุกครั้งที่เพิ่ม class ใหม่ใน index.html
const { execFileSync } = require('child_process');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');

function build(outFile) {
  const cli = require.resolve('tailwindcss/lib/cli.js', { paths: [root] });
  execFileSync(process.execPath, [cli, '-c', 'tailwind.config.js', '-i', 'tailwind.input.css', '-o', outFile, '--minify'],
    { cwd: root, stdio: 'pipe' });
  return fs.readFileSync(outFile, 'utf8');
}

function versionOf(css) {
  return crypto.createHash('sha1').update(css).digest('hex').slice(0, 10);
}

if (require.main === module) {
  const css = build(path.join(root, 'tailwind.css'));
  const file = path.join(root, 'index.html');
  const html = fs.readFileSync(file, 'utf8');
  if (!/tailwind\.css\?v=[\w.-]*/.test(html)) throw new Error('index.html ไม่มีลิงก์ tailwind.css?v=…');
  fs.writeFileSync(file, html.replace(/tailwind\.css\?v=[\w.-]*/, 'tailwind.css?v=' + versionOf(css)));
  console.log('tailwind.css ' + css.length + ' bytes · v=' + versionOf(css));
}

module.exports = { build, versionOf };
