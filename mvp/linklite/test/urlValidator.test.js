import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateLongUrl } from '../src/urlValidator.js';

const ok = (u, opts) => validateLongUrl(u, opts);
const bad = (u, opts, code = 'INVALID_URL') =>
  assert.throws(() => validateLongUrl(u, opts), (err) => err.status === 400 && err.code === code, `expected ${u} to be rejected`);

test('accepts and normalises public http(s) URLs', () => {
  assert.equal(ok('https://www.example.com/page?a=1#x'), 'https://www.example.com/page?a=1#x');
  assert.equal(ok('  HTTP://Example.COM/Path  '), 'http://example.com/Path');
  assert.equal(ok('https://93.184.216.34/'), 'https://93.184.216.34/');
  assert.equal(ok('https://[2606:4700::1111]/'), 'https://[2606:4700::1111]/');
});

test('rejects dangerous or non-web schemes', () => {
  bad('javascript:alert(1)');
  bad('data:text/html;base64,PHNjcmlwdD4=');
  bad('file:///etc/passwd');
  bad('ftp://example.com/file');
  bad('mailto:someone@example.com');
});

test('rejects empty, malformed and over-long input', () => {
  bad('');
  bad(undefined);
  bad(42);
  bad('not a url');
  bad('/relative/path');
  bad(`https://example.com/${'a'.repeat(2100)}`);
});

test('rejects internal and private destinations', () => {
  for (const u of [
    'http://localhost:8080/',
    'http://api.localhost/',
    'http://printer.local/',
    'http://127.0.0.1/',
    'http://2130706433/', // decimal form of 127.0.0.1
    'http://0x7f.1/', // hex form of 127.0.0.1
    'http://10.1.2.3/',
    'http://172.16.0.5/',
    'http://192.168.1.1/',
    'http://169.254.169.254/latest/meta-data/',
    'http://100.64.0.1/',
    'http://0.0.0.0/',
    'http://[::1]/',
    'http://[fe80::1]/',
    'http://[fd00::1]/',
    'http://[::ffff:127.0.0.1]/',
    'http://intranet/',
  ]) {
    bad(u);
  }
});

test('rejects embedded credentials', () => {
  bad('https://bank.example.com@evil.example.net/');
  bad('https://user:pass@example.com/');
});

test('rejects links back to the service itself (redirect loops)', () => {
  const opts = { ownHosts: ['lnk.example'] };
  bad('https://lnk.example/abc1234', opts);
  bad('https://www.lnk.example/', opts);
  assert.equal(ok('https://notlnk.example/', opts), 'https://notlnk.example/');
});

test('honours the blocklist (including subdomains)', () => {
  const opts = { blocklist: ['malware.example'] };
  bad('https://malware.example/', opts, 'URL_BLOCKED');
  bad('https://cdn.malware.example/x', opts, 'URL_BLOCKED');
  assert.ok(ok('https://example.org/', opts));
});
