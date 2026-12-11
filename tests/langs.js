// Checks that every language SnappyMail ships has a complete translation file.
// Usage: node tests/langs.js
const fs = require('fs');
const path = require('path');

const dir = path.join(__dirname, '..', 'multi-account-2fa', 'langs');
const SUPPORTED = ('ar be bg ca cs da de el en es et eu fa fi fr hu id is it ja ko lt lv nb nl pl pt-BR pt ro ru sk sl sv tr uk vi zh-TW zh').split(' ');
const SECTION = 'PLUGIN_MULTI_ACCOUNT_2FA';

const load = code => JSON.parse(fs.readFileSync(path.join(dir, code + '.json'), 'utf8'))[SECTION];
const en = load('en');
const keys = Object.keys(en).sort().join();
let failed = 0;
const fail = msg => { failed++; console.log('FAIL', msg); };

for (const code of SUPPORTED) {
	if (!fs.existsSync(path.join(dir, code + '.json'))) { fail(code + ': file missing'); continue; }
	let t;
	try { t = load(code); } catch (e) { fail(code + ': invalid JSON'); continue; }
	if (Object.keys(t).sort().join() !== keys) fail(code + ': keys differ from en');
	for (const k of Object.keys(en)) {
		if (typeof t[k] !== 'string' || !t[k].trim()) fail(code + '.' + k + ': empty');
		else if (/%[A-Z]+%/.test(en[k]) && !t[k].includes(en[k].match(/%[A-Z]+%/)[0])) fail(code + '.' + k + ': placeholder lost');
	}
}
for (const f of fs.readdirSync(dir)) {
	if (!SUPPORTED.includes(f.replace(/\.json$/, ''))) fail(f + ': not a SnappyMail language');
}
console.log(failed ? failed + ' problem(s)' : 'OK: ' + SUPPORTED.length + ' languages complete');
process.exit(failed ? 1 : 0);
