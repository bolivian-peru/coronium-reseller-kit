// lib/coronium.ts: how long a refused request says to wait. Not every 429 carries Retry-After,
// so the client falls back to retry_after_seconds in the body, then to 60 seconds.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { test } = require('node:test');
const ts = require('typescript');

const filename = path.join(__dirname, '../lib/coronium.ts');
const compiled = ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
}).outputText;

function load(fetchImpl) {
    const exports = {};
    vm.runInNewContext(compiled, {
        exports, console, Date, Response, Headers,
        process: { env: { CORONIUM_API_KEY: 'test-key', CORONIUM_API_BASE: 'https://api.example.test/api/v3' } },
        fetch: fetchImpl,
        require: name => { throw Error('Unexpected module ' + name); },
    });
    return exports;
}

async function refusal(status, body, headers = {}) {
    const { coronium } = load(async () => new Response(typeof body === 'string' ? body : JSON.stringify(body), { status, headers }));
    try {
        await coronium.proxies.list();
    } catch (err) {
        return err;
    }
    assert.fail('expected the call to throw');
}

test('Retry-After in seconds wins over the body', async () => {
    const err = await refusal(429, { error: 'Too many requests', code: 'rate_limited', retry_after_seconds: 30 }, { 'Retry-After': '5' });
    assert.equal(err.status, 429);
    assert.equal(err.retry_after_seconds, 5);
});

test('a 429 without the header uses retry_after_seconds from the body', async () => {
    const err = await refusal(429, { error: 'Renewed too often', code: 'renewal_burst', retry_after_seconds: 600 });
    assert.equal(err.retry_after_seconds, 600);
});

test('a 429 with neither waits 60 seconds', async () => {
    assert.equal((await refusal(429, { error: 'Too many requests' })).retry_after_seconds, 60);
    assert.equal((await refusal(429, 'Too Many Requests')).retry_after_seconds, 60);
    assert.equal((await refusal(429, { error: 'x' }, { 'Retry-After': 'soon' })).retry_after_seconds, 60);
    assert.equal((await refusal(429, { error: 'x', retry_after_seconds: 'later' }, { 'Retry-After': '-3' })).retry_after_seconds, 60);
    assert.equal((await refusal(429, { error: 'x', retry_after_seconds: true }, { 'Retry-After': '0' })).retry_after_seconds, 60);
    assert.equal((await refusal(429, { error: 'x' }, { 'Retry-After': new Date(Date.now() - 60_000).toUTCString() })).retry_after_seconds, 60);
    assert.equal((await refusal(429, { error: 'x', retry_after_seconds: '30' })).retry_after_seconds, 30);
    assert.equal((await refusal(429, { error: 'x' }, { 'Retry-After': '1.5' })).retry_after_seconds, 2);
});

test('an HTTP-date Retry-After counts the seconds until then', async () => {
    const at = new Date(Date.now() + 90_000).toUTCString();
    const err = await refusal(429, { error: 'x' }, { 'Retry-After': at });
    assert.ok(err.retry_after_seconds >= 88 && err.retry_after_seconds <= 91, String(err.retry_after_seconds));
});

test('other statuses: the header or body when given, otherwise nothing', async () => {
    assert.equal((await refusal(503, { error: 'pending', code: 'openvpn_profile_pending' }, { 'Retry-After': '120' })).retry_after_seconds, 120);
    assert.equal((await refusal(404, { error: 'Modem not found', code: 'modem_not_found' })).retry_after_seconds, undefined);
});
