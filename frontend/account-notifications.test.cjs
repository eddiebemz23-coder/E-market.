'use strict';

// Run with: node --test account-notifications.test.cjs
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');
const zod = require('zod');

const SOURCE_FILES = new Set([
  'src/lib/email.ts',
  'src/lib/otp.ts',
  'src/lib/auth/options.ts',
  'src/lib/auth/device-identity.ts',
  'src/lib/auth/guards.ts',
  'src/lib/services/two-factor.ts',
  'src/lib/services/reviews.ts',
  'src/lib/services/accounts.ts',
  'src/lib/services/account-closure.ts',
  'src/lib/services/moderation.ts',
  'src/lib/services/shops.ts',
  'src/lib/services/orders.ts',
  'src/lib/services/products.ts',
  'src/lib/services/checkout.ts',
  'src/lib/payments/index.ts',
  'src/lib/auth/password.ts',
  'src/lib/validation/auth.ts',
  'src/lib/validation/common.ts',
  'src/lib/validation/enums.ts',
  'src/lib/geo-africa.ts',
  'src/app/api/me/route.ts',
  'src/app/api/me/closure/route.ts',
  'src/app/api/admin/closures/[requestId]/route.ts',
  'prisma/seed-testing-goods.ts',
]);
const compiled = new Map();
const quietConsole = { warn() {}, error() {}, log() {} };

function loadTs(file, mocks, globals = {}) {
  assert.ok(SOURCE_FILES.has(file), `Source is not allowlisted: ${file}`);
  const filename = path.resolve(__dirname, file);
  if (!compiled.has(file)) {
    compiled.set(file, ts.transpileModule(readFileSync(filename, 'utf8'), {
      fileName: filename,
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
        esModuleInterop: true,
      },
    }).outputText);
  }
  const module = { exports: {} };
  const allowed = new Map(Object.entries(mocks));
  const requireMock = (specifier) => {
    if (!allowed.has(specifier)) throw new Error(`Unmocked import in ${file}: ${specifier}`);
    return allowed.get(specifier);
  };
  const execute = new vm.Script(
    `(function (exports, require, module) {\n${compiled.get(file)}\n})`,
    { filename },
  ).runInNewContext({
    console: quietConsole,
    // Never expose the host process or its environment (including secrets).
    process: Object.freeze({ env: Object.freeze({}) }),
    ...globals,
  }, { timeout: 1000 });
  execute(module.exports, requireMock, module);
  return module.exports;
}

function strictMocks(t, object, label) {
  const violations = [];
  t.after(() => assert.deepEqual(violations, [], 'Unexpected mock access must not be swallowed'));
  function wrap(value, name) {
    if (!value || typeof value !== 'object') return value;
    const target = Object.fromEntries(Object.entries(value).map(([key, item]) => [key, wrap(item, `${name}.${key}`)]));
    return new Proxy(target, {
      get(current, key) {
        if (Object.hasOwn(current, key)) return current[key];
        const message = `Unmocked access: ${name}.${String(key)}`;
        violations.push(message);
        throw new Error(message);
      },
    });
  }
  return wrap(object, label);
}

const plain = (value) => JSON.parse(JSON.stringify(value));
const copy = (value) => structuredClone(value);
const nextTurn = () => new Promise((resolve) => setImmediate(resolve));
function deferred() {
  let resolve;
  const promise = new Promise((done) => { resolve = done; });
  return { promise, resolve };
}
function check(name, fn) { test(name, { timeout: 5000 }, fn); }
function project(row, select) {
  if (!row) return null;
  return copy(select ? Object.fromEntries(Object.keys(select).map((key) => [key, row[key]])) : row);
}
function assignDefined(row, data) {
  for (const [key, value] of Object.entries(data)) {
    if (value === undefined) continue;
    row[key] = value && typeof value === 'object' && Object.hasOwn(value, 'increment')
      ? row[key] + value.increment
      : copy(value);
  }
  return row;
}
function ordered(events, ...expected) {
  let previous = -1;
  for (const event of expected) {
    const index = events.indexOf(event, previous + 1);
    assert.ok(index > previous, `Expected ${expected.join(' < ')}; got ${events.join(', ')}`);
    previous = index;
  }
}
function noSensitiveText(messages, values) {
  const text = JSON.stringify(messages);
  for (const value of values) assert.equal(text.includes(value), false, `Notification leaked fixture value: ${value}`);
}

const USER_ID = 'user-amina-001';
const OLD_EMAIL = 'amina.old@example.test';
const NEW_EMAIL = 'amina.new@example.test';
const CURRENT_PASSWORD = 'Current-example-71!';
const NEW_PASSWORD = 'Replacement-example-82!';
const OLD_HASH = '$2b$12$fixture-old-hash-not-a-real-credential';
const NEW_HASH = '$2b$12$fixture-new-hash-not-a-real-credential';
const VERIFIED_AT = new Date('2026-10-01T12:00:00Z');
class FixturePrismaError extends Error {
  constructor(code, message = 'Fixture Prisma error') {
    super(message);
    this.code = code;
  }
}
const prismaTypes = { PrismaClientKnownRequestError: FixturePrismaError };
function userRow(overrides = {}) {
  return {
    id: USER_ID, name: 'Amina N.', phone: '+256772123456', email: OLD_EMAIL,
    role: 'BUYER', avatarUrl: null, preferredCurrency: 'UGX', languageCode: 'sw',
    phoneVerified: VERIFIED_AT, emailVerified: VERIFIED_AT,
    createdAt: new Date('2025-05-06T09:00:00Z'), gender: 'FEMALE',
    marketingOptIn: true, whatsappOptIn: true, passwordHash: OLD_HASH,
    failedLoginCount: 3, lockedUntil: new Date('2026-11-16T15:00:00Z'),
    ...overrides,
  };
}

function emailFixture(t, options = {}) {
  const events = options.events ?? [];
  const rows = [];
  const mails = [];
  const logs = [];
  const lookups = [];
  const transports = [];
  const updates = [];
  const config = {
    NODE_ENV: 'production', SMTP_HOST: 'smtp.example.test', SMTP_PORT: 587,
    SMTP_USER: 'mailer@example.test', SMTP_PASS: 'fixture-only-smtp-password',
    EMAIL_FROM: 'Bemz <notices@example.test>', ...options.config,
  };
  const prisma = strictMocks(t, {
    user: {
      async findUnique(query) {
        lookups.push(plain(query));
        events.push('email.lookup');
        return options.lookup ? options.lookup(query) : { email: OLD_EMAIL };
      },
    },
    notification: {
      async create({ data }) {
        if (options.createError) throw options.createError;
        const row = { id: `notification-${rows.length + 1}`, ...copy(data) };
        rows.push(row);
        events.push('notification.queued');
        return copy(row);
      },
      async update({ where, data }) {
        updates.push({ where: plain(where), data: plain(data) });
        if (options.updateError) throw options.updateError;
        const row = rows.find((item) => item.id === where.id);
        assert.ok(row, 'Notification update must target a queued row');
        assignDefined(row, data);
        events.push(`notification.${data.status.toLowerCase()}`);
        return copy(row);
      },
    },
  }, 'email.prisma');
  const api = loadTs('src/lib/email.ts', {
    'server-only': {},
    './prisma': { prisma },
    './env': { env: () => config },
    nodemailer: {
      createTransport(settings) {
        transports.push(plain(settings));
        return {
          async sendMail(input) {
            mails.push(plain(input));
            events.push(`smtp.start:${input.to}`);
            const result = options.sendMail ? await options.sendMail(input) : { messageId: `test-smtp-${mails.length}` };
            events.push(`smtp.finish:${input.to}`);
            return result;
          },
        };
      },
    },
  }, { console: Object.fromEntries(['warn', 'error', 'log'].map((level) => [level, (...args) => logs.push({ level, args })])) });
  return { ...api, rows, mails, logs, events, lookups, transports, updates };
}

const notice = (overrides = {}) => ({
  userId: USER_ID, template: 'profile_updated', subject: 'Account details changed',
  message: 'Your account name changed.', ...overrides,
});

function serviceFixture(t, database, options = {}) {
  const events = options.events ?? [];
  const email = emailFixture(t, { ...options.email, events, lookup: options.lookup ?? (async () => ({ email: OLD_EMAIL })) });
  const notices = [];
  const credentialCalls = [];
  const password = loadTs('src/lib/auth/password.ts', {
    bcryptjs: {
      async hash(value) { credentialCalls.push(['hash', value]); return NEW_HASH; },
      async compare(value, hash) {
        credentialCalls.push(['verify', value, hash]);
        return value === CURRENT_PASSWORD && hash === OLD_HASH;
      },
    },
  });
  const http = Object.fromEntries([
    ['conflict', 409], ['forbidden', 403], ['notFound', 404], ['unprocessable', 422],
    ['unauthorized', 401], ['serviceUnavailable', 503], ['tooManyRequests', 429],
  ].map(([name, status]) => [name, (message) => Object.assign(new Error(message), { status })]));
  function phone(raw) {
    const number = raw.replace(/[ ()-]/g, '');
    return /^\+[1-9]\d{8,14}$/.test(number)
      ? { ok: true, phone: { e164: number, region: 'UG' } }
      : { ok: false, message: 'Invalid fixture phone' };
  }
  const deps = {
    'server-only': {},
    '../prisma': { prisma: strictMocks(t, database, 'accounts.prisma'), Prisma: prismaTypes },
    '../auth/password': password,
    '../phone': {
      tryNormalisePhone: phone,
      normalisePhone(raw) {
        const result = phone(raw);
        if (!result.ok) throw http.unprocessable(result.message);
        return result.phone;
      },
    },
    '../http': http,
    '../auth/device-identity': {
      async assertNoBannedIdentifier(input) {
        events.push('identity.checked');
        if (options.bannedIdentity) throw http.forbidden('This email, phone number, or device is permanently banned from Bemz');
      },
      async recordAccountIdentity() { events.push('identity.recorded'); },
      async snapshotPermanentBan(tx, userId, input, reason) {
        events.push('ban.snapshotted');
        if (options.snapshotBan) await options.snapshotBan({ tx, userId, input: copy(input), reason });
      },
      async isBannedHash() { return Boolean(options.bannedDevice); },
    },
    '../slug': { uniqueSlug: async (value) => value.toLowerCase().replace(/\s+/g, '-'), shopSlugTaken: async () => false },
    '../email': {
      async notifyAccountChange(input) {
        notices.push(copy(input));
        events.push('notify.start');
        await email.notifyAccountChange(input);
        events.push('notify.finish');
      },
    },
  };
  return {
    api: loadTs('src/lib/services/accounts.ts', deps), email, notices, events, credentialCalls,
    loadClosure: () => loadTs('src/lib/services/account-closure.ts', deps),
    loadModeration: () => loadTs('src/lib/services/moderation.ts', { ...deps, '../env': {} }),
    loadShops: () => loadTs('src/lib/services/shops.ts', {
      ...deps,
      '../env': { env() { throw new Error('Environment access is not expected in shop change tests'); } },
      '../cloudinary': strictMocks(t, {
        async destroyAsset() { events.push('asset.destroy'); return true; },
      }, 'cloudinary'),
    }),
  };
}

function profileFixture(t, options = {}) {
  let user = options.user === null ? null : userRow(options.user);
  const events = [];
  const writes = [];
  const reads = [];
  const conflicts = [];
  const revokedChallenges = [];
  const harness = serviceFixture(t, {
    twoFactorChallenge: {
      async updateMany(query) { revokedChallenges.push(plain(query)); return { count: 1 }; },
    },
    user: {
      async findUnique(query) { reads.push(plain(query)); return project(user, query.select); },
      async findFirst(query) { conflicts.push(plain(query)); return options.duplicate ? { id: 'another-user' } : null; },
      async update(query) {
        writes.push(plain(query));
        events.push('user.write.start');
        if (options.writeGate) await options.writeGate.promise;
        if (options.concurrentStatus) user.status = options.concurrentStatus;
        if (query.where?.status?.not && user.status === query.where.status.not) {
          throw new FixturePrismaError('P2025');
        }
        if (options.writeError) throw options.writeError;
        assignDefined(user, query.data);
        events.push('user.committed');
        return project(user, query.select);
      },
    },
  }, { events, email: options.email, bannedIdentity: options.bannedIdentity, lookup: async (query) => project(user, query.select) });
  return { ...harness, writes, reads, conflicts, revokedChallenges, get user() { return copy(user); } };
}

check('loader blocks any non-allowlisted source and any import without an explicit mock', () => {
  assert.throws(() => loadTs('src/lib/env.ts', {}), /not allowlisted/);
  assert.throws(() => loadTs('src/lib/email.ts', { 'server-only': {} }), /Unmocked import.*nodemailer/);
});

check('notifyAccountChange looks up the account email, queues and awaits an SMTP delivery', async (t) => {
  const f = emailFixture(t);
  await f.notifyAccountChange(notice());
  assert.deepEqual(f.lookups, [{ where: { id: USER_ID }, select: { email: true } }]);
  assert.equal(f.mails.length, 1);
  assert.equal(f.mails[0].to, OLD_EMAIL);
  assert.equal(f.mails[0].from, 'Bemz <notices@example.test>');
  assert.equal(f.rows[0].userId, USER_ID);
  assert.equal(f.rows[0].channel, 'EMAIL');
  assert.equal(f.rows[0].template, 'profile_updated');
  assert.equal(f.rows[0].status, 'SENT');
  assert.ok(f.rows[0].sentAt);
  assert.match(f.mails[0].text, /Time \(UTC\): \d{4}-\d{2}-\d{2}T/);
  assert.match(f.mails[0].text, /contact Bemz support immediately/);
  assert.match(f.mails[0].text, /Never share your password or verification codes/);
  ordered(f.events, 'notification.queued', `smtp.start:${OLD_EMAIL}`, `smtp.finish:${OLD_EMAIL}`, 'notification.sent');
});

check('notifyAccountChange normalizes and deduplicates recipients without looking up the default', async (t) => {
  const f = emailFixture(t);
  await f.notifyAccountChange(notice({ recipients: [OLD_EMAIL.toUpperCase(), ` ${OLD_EMAIL} `, NEW_EMAIL, null, ''] }));
  assert.deepEqual(f.mails.map((mail) => mail.to), [OLD_EMAIL, NEW_EMAIL]);
  assert.equal(f.lookups.length, 0);
  assert.equal(f.rows.length, 2);
  assert.equal(f.transports.length, 1, 'Reuse the isolated SMTP transport');
});

for (const [label, options, recipients] of [
  ['null email', { lookup: async () => ({ email: null }) }, undefined],
  ['missing user', { lookup: async () => null }, undefined],
  ['empty email', { lookup: async () => ({ email: '' }) }, undefined],
  ['explicit empty list', {}, []],
  ['null and empty recipients', {}, [null, '']],
]) {
  check(`notifyAccountChange skips ${label}`, async (t) => {
    const f = emailFixture(t, options);
    await f.notifyAccountChange(notice({ recipients }));
    assert.equal(f.rows.length, 0);
    assert.equal(f.mails.length, 0);
    assert.equal(f.transports.length, 0);
  });
}

check('notifyAccountChange skips whitespace-only recipients after normalization', async (t) => {
  const f = emailFixture(t);
  await f.notifyAccountChange(notice({ recipients: [null, '', ' \t '] }));
  assert.equal(f.mails.length, 0, 'A blank address must not be passed to SMTP');
  assert.equal(f.rows.length, 0);
});

for (const failingRecipient of [OLD_EMAIL, NEW_EMAIL]) {
  check(`notifyAccountChange attempts both addresses when ${failingRecipient} fails`, async (t) => {
    const f = emailFixture(t, {
      async sendMail({ to }) { if (to === failingRecipient) throw new Error('Fixture SMTP rejection'); return { messageId: 'accepted' }; },
    });
    await assert.doesNotReject(f.notifyAccountChange(notice({ recipients: [OLD_EMAIL, NEW_EMAIL] })));
    assert.deepEqual(f.mails.map((mail) => mail.to), [OLD_EMAIL, NEW_EMAIL]);
    assert.deepEqual(f.rows.map((row) => row.status), [OLD_EMAIL, NEW_EMAIL].map((to) => to === failingRecipient ? 'FAILED' : 'SENT'));
    assert.equal(f.logs.filter((log) => log.level === 'error').length, 1);
  });
}

check('notifyAccountChange waits for every recipient, even after another recipient fails', async (t) => {
  const gate = deferred();
  const started = deferred();
  t.after(() => gate.resolve());
  const f = emailFixture(t, {
    async sendMail({ to }) {
      if (to === OLD_EMAIL) throw new Error('First recipient failed');
      started.resolve();
      await gate.promise;
      return { messageId: 'delayed-delivery' };
    },
  });
  let settled = false;
  const operation = f.notifyAccountChange(notice({ recipients: [OLD_EMAIL, NEW_EMAIL] })).then(() => { settled = true; });
  await started.promise;
  await nextTurn();
  assert.equal(settled, false);
  assert.deepEqual(f.rows.map((row) => row.status), ['FAILED', 'QUEUED']);
  gate.resolve();
  await operation;
  assert.deepEqual(f.rows.map((row) => row.status), ['FAILED', 'SENT']);
});

for (const missing of ['SMTP_HOST', 'SMTP_USER', 'SMTP_PASS']) {
  check(`production missing ${missing} records FAILED and does not simulate or contact SMTP`, async (t) => {
    const f = emailFixture(t, { config: { [missing]: '' } });
    await assert.doesNotReject(f.notifyAccountChange(notice()));
    assert.equal(f.rows[0].status, 'FAILED');
    assert.equal(f.rows[0].providerMessageId, undefined);
    assert.equal(f.mails.length, 0);
    assert.equal(f.transports.length, 0);
    assert.equal(f.logs.some((log) => String(log.args[0]).includes('simulated')), false);
  });
}

check('sendEmail rejects when production SMTP is missing, after persisting FAILED', async (t) => {
  const f = emailFixture(t, { config: { SMTP_HOST: '' } });
  await assert.rejects(f.sendEmail({ ...notice(), to: OLD_EMAIL }), /not configured/);
  assert.equal(f.rows[0].status, 'FAILED');
});

check('development missing SMTP explicitly returns a simulated SENT notification', async (t) => {
  const f = emailFixture(t, { config: { NODE_ENV: 'development', SMTP_HOST: '', SMTP_USER: '', SMTP_PASS: '' } });
  const result = await f.sendEmail({ ...notice(), to: OLD_EMAIL });
  assert.deepEqual(plain(result), { providerMessageId: 'simulated:notification-1', simulated: true });
  assert.equal(f.rows[0].status, 'SENT');
  assert.equal(f.rows[0].providerMessageId, result.providerMessageId);
  assert.equal(f.mails.length, 0);
});

check('SMTP errors persist FAILED; the notifier catches errors without logging secrets', async (t) => {
  const secret = 'fixture-provider-credential-never-log';
  const f = emailFixture(t, { sendMail: async () => { throw new Error(secret); } });
  await assert.doesNotReject(f.notifyAccountChange(notice()));
  assert.equal(f.rows[0].status, 'FAILED');
  noSensitiveText(f.logs, [secret, 'fixture-only-smtp-password', OLD_EMAIL]);
});

for (const [name, options] of [
  ['recipient lookup fails', { lookup: async () => { throw new Error('Fixture database unavailable'); } }],
  ['notification creation fails', { createError: new Error('Fixture notification insert failure') }],
  ['failure persistence also fails', { sendMail: async () => { throw new Error('Fixture SMTP failure'); }, updateError: new Error('Fixture notification update failure') }],
]) {
  check(`notifier remains best effort when ${name}`, async (t) => {
    const f = emailFixture(t, options);
    await assert.doesNotReject(f.notifyAccountChange(notice()));
    assert.ok(f.logs.some((log) => log.level === 'error'));
  });
}

check('profile updates only supplied changed fields, preserves locale and verification, then emails', async (t) => {
  const f = profileFixture(t);
  const result = await f.api.updateProfile(USER_ID, { name: 'Amina K.', marketingOptIn: false, email: OLD_EMAIL });
  assert.deepEqual(f.writes[0].data, { name: 'Amina K.', marketingOptIn: false });
  assert.equal(result.name, 'Amina K.');
  assert.equal(result.languageCode, 'sw');
  assert.equal(f.user.emailVerified.toISOString(), VERIFIED_AT.toISOString());
  assert.equal(f.conflicts.length, 0);
  assert.equal(f.notices[0].template, 'profile_updated');
  assert.match(f.notices[0].message, /name, marketing preference/);
  assert.doesNotMatch(f.notices[0].message, /email address.*changed/);
  assert.equal(f.email.mails.length, 1, 'Same old/new address is deduplicated');
  assert.equal(Object.hasOwn(result, 'passwordHash'), false);
  ordered(f.events, 'user.committed', 'notify.start', `smtp.finish:${OLD_EMAIL}`, 'notify.finish');
});

check('unchanged profile returns the public user without writing or notifying', async (t) => {
  const f = profileFixture(t);
  const result = await f.api.updateProfile(USER_ID, { name: 'Amina N.', email: OLD_EMAIL, languageCode: 'sw', marketingOptIn: true });
  assert.equal(result.id, USER_ID);
  assert.equal(result.email, OLD_EMAIL);
  for (const privateField of ['gender', 'marketingOptIn', 'whatsappOptIn', 'passwordHash', 'emailVerified']) {
    assert.equal(Object.hasOwn(result, privateField), false);
  }
  assert.equal(f.writes.length, 0);
  assert.equal(f.notices.length, 0);
  assert.equal(f.conflicts.length, 0);
});

check('email replacement clears verification and notifies both previous and saved addresses', async (t) => {
  const f = profileFixture(t);
  const result = await f.api.updateProfile(USER_ID, { email: NEW_EMAIL, currentPassword: CURRENT_PASSWORD });
  assert.deepEqual(f.writes[0].data, { email: NEW_EMAIL, emailVerified: null });
  assert.deepEqual(f.conflicts[0].where, { email: NEW_EMAIL, NOT: { id: USER_ID } });
  assert.equal(result.email, NEW_EMAIL);
  assert.deepEqual(plain(f.notices[0].recipients), [OLD_EMAIL, NEW_EMAIL]);
  assert.deepEqual(f.email.mails.map((mail) => mail.to), [OLD_EMAIL, NEW_EMAIL]);
  assert.match(f.notices[0].message, /does not verify the new address/);
  assert.equal(f.user.emailVerified, null);
  assert.equal(f.revokedChallenges.length, 1);
  assert.deepEqual(f.revokedChallenges[0].where, { userId: USER_ID, consumedAt: null });
});

check('email changes reject a stolen session without the current password and revoke nothing', async (t) => {
  const f = profileFixture(t);
  await assert.rejects(f.api.updateProfile(USER_ID, { email: NEW_EMAIL }), { status: 403 });
  await assert.rejects(f.api.updateProfile(USER_ID, { email: NEW_EMAIL, currentPassword: 'wrong-password' }), { status: 403 });
  assert.equal(f.writes.length, 0);
  assert.equal(f.revokedChallenges.length, 0);
  assert.equal(f.email.mails.length, 0);
});

check('adding the first profile email sends only to the new address', async (t) => {
  const f = profileFixture(t, { user: { email: null, emailVerified: null } });
  await f.api.updateProfile(USER_ID, { email: NEW_EMAIL, currentPassword: CURRENT_PASSWORD });
  assert.deepEqual(f.email.mails.map((mail) => mail.to), [NEW_EMAIL]);
});

check('profile changes without an account email save without attempting SMTP', async (t) => {
  const f = profileFixture(t, { user: { email: null } });
  const result = await f.api.updateProfile(USER_ID, { name: 'Amina K.' });
  assert.equal(result.name, 'Amina K.');
  assert.equal(f.email.rows.length, 0);
  assert.equal(f.email.mails.length, 0);
});

for (const [name, options, patch, status] of [
  ['duplicate email', { duplicate: true }, { email: NEW_EMAIL, currentPassword: CURRENT_PASSWORD }, 409],
  ['missing account', { user: null }, { name: 'Amina K.' }, 404],
  ['empty patch', {}, {}, 422],
]) {
  check(`profile rejects ${name} without a write or email`, async (t) => {
    const f = profileFixture(t, options);
    await assert.rejects(f.api.updateProfile(USER_ID, patch), { status });
    assert.equal(f.writes.length, 0);
    assert.equal(f.notices.length, 0);
    assert.equal(f.email.rows.length, 0);
  });
}

check('failed profile persistence sends no email and leaves the previous email verified', async (t) => {
  const failure = new Error('Fixture unique-constraint race');
  const f = profileFixture(t, { writeError: failure });
  await assert.rejects(f.api.updateProfile(USER_ID, { email: NEW_EMAIL, currentPassword: CURRENT_PASSWORD }), (error) => error === failure);
  assert.equal(f.user.email, OLD_EMAIL);
  assert.equal(f.user.emailVerified.toISOString(), VERIFIED_AT.toISOString());
  assert.equal(f.notices.length, 0);
  assert.equal(f.email.rows.length, 0);
});

check('profile waits for the database save, then waits for notification delivery', async (t) => {
  const saveGate = deferred();
  const sendGate = deferred();
  const sendStarted = deferred();
  t.after(() => { saveGate.resolve(); sendGate.resolve(); });
  const f = profileFixture(t, {
    writeGate: saveGate,
    email: { async sendMail() { sendStarted.resolve(); await sendGate.promise; return { messageId: 'delayed' }; } },
  });
  let settled = false;
  const operation = f.api.updateProfile(USER_ID, { name: 'Amina K.' }).then((result) => { settled = true; return result; });
  await nextTurn();
  assert.equal(f.writes.length, 1);
  assert.equal(f.notices.length, 0, 'No notification may start before persistence succeeds');
  saveGate.resolve();
  await sendStarted.promise;
  await nextTurn();
  assert.equal(f.user.name, 'Amina K.');
  assert.equal(settled, false, 'Saved response must await SMTP, not fire and forget');
  sendGate.resolve();
  assert.equal((await operation).name, 'Amina K.');
});

for (const [name, email] of [
  ['SMTP rejection', { sendMail: async () => { throw new Error('Fixture SMTP failure'); } }],
  ['production SMTP missing', { config: { SMTP_PASS: '' } }],
  ['notification insert failure', { createError: new Error('Fixture notification failure') }],
]) {
  check(`saved profile still succeeds after ${name}`, async (t) => {
    const f = profileFixture(t, { email });
    const result = await f.api.updateProfile(USER_ID, { email: NEW_EMAIL, currentPassword: CURRENT_PASSWORD });
    assert.equal(result.email, NEW_EMAIL);
    assert.equal(f.user.email, NEW_EMAIL);
    if (!email.createError) assert.deepEqual(f.email.rows.map((row) => row.status), ['FAILED', 'FAILED']);
  });
}

for (const firstPassword of [false, true]) {
  check(`password ${firstPassword ? 'addition' : 'change'} saves before notifying and never discloses credentials`, async (t) => {
    const f = profileFixture(t, { user: { passwordHash: firstPassword ? null : OLD_HASH } });
    const result = await f.api.changePassword(USER_ID, { currentPassword: firstPassword ? undefined : CURRENT_PASSWORD, newPassword: NEW_PASSWORD });
    assert.deepEqual(plain(result), { hasPassword: true });
    assert.deepEqual(f.writes[0].data, { passwordHash: NEW_HASH, failedLoginCount: 0, lockedUntil: null });
    assert.equal(f.credentialCalls.filter(([action]) => action === 'verify').length, firstPassword ? 0 : 1);
    assert.equal(f.notices[0].template, 'password_changed');
    assert.match(f.notices[0].message, firstPassword ? /added/ : /changed/);
    assert.equal(f.email.mails[0].to, OLD_EMAIL);
    noSensitiveText([f.notices, f.email.mails, f.email.rows], [CURRENT_PASSWORD, NEW_PASSWORD, OLD_HASH, NEW_HASH]);
    ordered(f.events, 'user.committed', 'notify.start', 'notify.finish');
  });
}

for (const currentPassword of ['wrong-current-99', undefined]) {
  check(`existing password rejects ${currentPassword ? 'incorrect' : 'missing'} current password without email`, async (t) => {
    const f = profileFixture(t);
    await assert.rejects(f.api.changePassword(USER_ID, { currentPassword, newPassword: NEW_PASSWORD }), { status: 403 });
    assert.equal(f.writes.length, 0);
    assert.equal(f.notices.length, 0);
    assert.equal(f.credentialCalls.some(([action]) => action === 'hash'), false);
  });
}

for (const newPassword of ['short1', 'lettersOnly', '1234567890']) {
  check(`weak password ${newPassword} is rejected by real strength validation without email`, async (t) => {
    const f = profileFixture(t);
    await assert.rejects(f.api.changePassword(USER_ID, { currentPassword: CURRENT_PASSWORD, newPassword }), { status: 422 });
    assert.equal(f.writes.length, 0);
    assert.equal(f.notices.length, 0);
    assert.equal(f.credentialCalls.some(([action]) => action === 'hash'), false);
  });
}

check('password removal commits before notifying and never includes the password or hash', async (t) => {
  const f = profileFixture(t);
  const result = await f.api.removePassword(USER_ID, { currentPassword: CURRENT_PASSWORD });
  assert.deepEqual(plain(result), { hasPassword: false });
  assert.deepEqual(f.writes[0].data, { passwordHash: null });
  assert.equal(f.user.passwordHash, null);
  assert.equal(f.notices[0].template, 'password_removed');
  assert.match(f.notices[0].message, /verification code/);
  noSensitiveText([f.notices, f.email.mails, f.email.rows], [CURRENT_PASSWORD, OLD_HASH, NEW_HASH]);
  ordered(f.events, 'user.committed', 'notify.start', 'notify.finish');
});

for (const [label, user, currentPassword, status] of [
  ['wrong current password', {}, 'wrong-password', 403],
  ['OTP-only account', { passwordHash: null }, CURRENT_PASSWORD, 422],
  ['missing account', null, CURRENT_PASSWORD, 422],
]) {
  check(`password removal rejects ${label} without writes or notices`, async (t) => {
    const f = profileFixture(t, { user });
    await assert.rejects(f.api.removePassword(USER_ID, { currentPassword }), { status });
    assert.equal(f.writes.length, 0);
    assert.equal(f.notices.length, 0);
  });
}

for (const method of ['changePassword', 'removePassword']) {
  check(`${method} sends nothing if saving fails`, async (t) => {
    const failure = new Error('Fixture user update failure');
    const f = profileFixture(t, { writeError: failure });
    await assert.rejects(f.api[method](USER_ID, { currentPassword: CURRENT_PASSWORD, newPassword: NEW_PASSWORD }), (error) => error === failure);
    assert.equal(f.user.passwordHash, OLD_HASH);
    assert.equal(f.notices.length, 0);
  });
  check(`${method} still succeeds when SMTP fails after saving`, async (t) => {
    const f = profileFixture(t, { email: { sendMail: async () => { throw new Error('Fixture SMTP failure'); } } });
    const result = await f.api[method](USER_ID, { currentPassword: CURRENT_PASSWORD, newPassword: NEW_PASSWORD });
    assert.equal(result.hasPassword, method === 'changePassword');
    assert.equal(f.email.rows[0].status, 'FAILED');
  });
}

const PAYOUT = {
  id: 'payout-account-001', shopId: 'shop-amina-001', provider: 'BANK',
  accountNumber: '998877665544', accountName: 'Amina N. Trading', bankName: 'Fixture Bank',
  isVerified: true, verifiedAt: VERIFIED_AT,
};
function payoutFixture(t, options = {}) {
  let account = options.account === null ? null : { ...PAYOUT, ...options.account };
  const writes = [];
  const ownerReads = [];
  const events = [];
  const harness = serviceFixture(t, {
    payoutAccount: {
      async findUnique({ where, select }) { assert.equal(where.shopId, PAYOUT.shopId); return project(account, select); },
      async upsert(query) {
        writes.push(plain(query));
        if (options.writeError) throw options.writeError;
        account = assignDefined(account ?? { id: PAYOUT.id, isVerified: false, verifiedAt: null }, account ? query.update : query.create);
        events.push('payout.committed');
        return project(account, query.select);
      },
    },
    shop: {
      async findUniqueOrThrow(query) {
        ownerReads.push(plain(query));
        if (options.missingShop) throw new Error('Fixture shop not found');
        return { ownerId: USER_ID };
      },
    },
  }, { events, email: options.email });
  return { ...harness, writes, ownerReads, get account() { return copy(account); } };
}
const payoutInput = (overrides = {}) => ({ provider: PAYOUT.provider, accountNumber: PAYOUT.accountNumber, accountName: PAYOUT.accountName, bankName: PAYOUT.bankName, ...overrides });

for (const omitBank of [false, true]) {
  check(`unchanged payout preserves verification and skips writes/emails with bank name ${omitBank ? 'omitted' : 'supplied'}`, async (t) => {
    const f = payoutFixture(t);
    const result = await f.api.upsertPayoutAccount(PAYOUT.shopId, payoutInput({ accountNumber: '9988 7766 5544', bankName: omitBank ? undefined : PAYOUT.bankName }));
    assert.equal(result.isVerified, true);
    assert.equal(f.account.verifiedAt.toISOString(), VERIFIED_AT.toISOString());
    assert.equal(f.writes.length, 0);
    assert.equal(f.ownerReads.length, 0);
    assert.equal(f.notices.length, 0);
  });
}

for (const changed of [
  { accountNumber: '112233445566' },
  { accountName: 'Amina Updated Trading' },
  { bankName: 'Another Fixture Bank' },
  { provider: 'MTN_MOMO', accountNumber: '+256 772 987654' },
]) {
  check(`payout change to ${Object.keys(changed).join('/')} invalidates verification and notifies the owner without financial details`, async (t) => {
    const f = payoutFixture(t);
    const input = payoutInput(changed);
    const result = await f.api.upsertPayoutAccount(PAYOUT.shopId, input);
    assert.equal(result.isVerified, false);
    assert.equal(f.account.verifiedAt, null);
    assert.equal(f.writes[0].update.isVerified, false);
    assert.equal(f.notices[0].userId, USER_ID);
    assert.equal(f.notices[0].template, 'payout_account_changed');
    assert.equal(f.email.lookups.length, 1, 'Payout notification resolves the owner account email');
    noSensitiveText([f.notices, f.email.mails, f.email.rows], [
      PAYOUT.accountNumber, input.accountNumber, result.accountNumber,
      PAYOUT.accountName, input.accountName, PAYOUT.bankName, input.bankName,
    ]);
    ordered(f.events, 'payout.committed', 'notify.start', 'notify.finish');
  });
}

check('first payout account notifies only after successful creation', async (t) => {
  const f = payoutFixture(t, { account: null });
  const result = await f.api.upsertPayoutAccount(PAYOUT.shopId, payoutInput());
  assert.equal(result.accountNumber, PAYOUT.accountNumber);
  assert.equal(result.isVerified, false);
  assert.equal(f.notices.length, 1);
  ordered(f.events, 'payout.committed', 'notify.start');
});

for (const [label, options, input, expected] of [
  ['failed save', { writeError: new Error('Fixture payout failure') }, payoutInput({ accountNumber: '112233445566' }), /payout failure/],
  ['missing shop', { missingShop: true }, payoutInput({ accountNumber: '112233445566' }), /shop not found/],
  ['invalid mobile money number', {}, payoutInput({ provider: 'MTN_MOMO', accountNumber: 'invalid' }), { status: 422 }],
]) {
  check(`payout ${label} sends no email`, async (t) => {
    const f = payoutFixture(t, options);
    await assert.rejects(f.api.upsertPayoutAccount(PAYOUT.shopId, input), expected);
    assert.equal(f.notices.length, 0);
    assert.equal(f.account.isVerified, true);
  });
}

const DISTRICT = {
  id: 101, name: 'Kampala', code: 'KLA', isMajor: true, countryId: 1,
  country: { code: 'UG', name: 'Uganda', currency: 'UGX', isActive: true },
  zone: { id: 10, name: 'Kampala Metro', code: 'KLA-METRO', cashOnDeliveryAllowed: true, estimatedDaysMin: 1, estimatedDaysMax: 2 },
};
function addressRow(overrides = {}) {
  return {
    id: 'address-home-001', userId: USER_ID, label: 'Home', recipientName: 'Amina N.',
    recipientPhone: '+256772123456', alternativePhone: null, countryId: 1, districtId: 101,
    district: copy(DISTRICT), subcounty: 'Central', parish: 'Nakasero', village: null,
    streetAddress: '17 Fixture Road', nearestLandmark: 'Fixture Library',
    deliveryNote: 'Use the blue gate', lat: 0.3136, lng: 32.5811, pinCode: null,
    isDefault: true, archivedAt: null, createdAt: new Date('2026-10-20T10:00:00Z'),
    ...overrides,
  };
}
const ADDRESS_INPUT = {
  label: 'Office', recipientName: 'Amina N.', recipientPhone: '+256 772 123456',
  districtId: 101, streetAddress: '44 Fixture Avenue', nearestLandmark: 'Fixture Workshop',
  deliveryNote: 'Call on arrival', isDefault: false,
};
function addressFixture(t, options = {}) {
  let rows = copy(options.rows ?? [addressRow(), addressRow({ id: 'address-office-002', label: 'Office', isDefault: false })]);
  const events = [];
  const operations = [];
  function match(row, where = {}) {
    return Object.entries(where).every(([key, value]) => {
      if (key === 'id' && value && typeof value === 'object') return row.id !== value.not;
      return row[key] === value;
    });
  }
  const harness = serviceFixture(t, {
    district: { async findUnique() { return options.invalidDistrict ? null : copy(DISTRICT); } },
    shippingAddress: {
      async count({ where }) { return rows.filter((row) => match(row, where)).length; },
      async findUnique({ where, select }) { return project(rows.find((row) => match(row, where)), select); },
      async findUniqueOrThrow({ where }) {
        const row = rows.find((item) => match(item, where));
        assert.ok(row, 'Fixture address must exist');
        return copy(row);
      },
    },
    async $transaction(callback) {
      events.push('transaction.begin');
      let working = copy(rows);
      function write(name, query) {
        operations.push({ name, ...plain(query) });
        if (options.writeError) throw options.writeError;
      }
      const tx = strictMocks(t, {
        shippingAddress: {
          async updateMany(query) {
            write('updateMany', query);
            const matches = working.filter((row) => match(row, query.where));
            for (const row of matches) assignDefined(row, query.data);
            return { count: matches.length };
          },
          async create(query) {
            write('create', query);
            const row = assignDefined(addressRow({ id: 'address-created-003', isDefault: false }), query.data);
            working.push(row);
            return copy(row);
          },
          async update(query) {
            write('update', query);
            const row = working.find((item) => match(item, query.where));
            assert.ok(row);
            const { district, ...data } = query.data;
            assignDefined(row, data);
            if (district) { row.districtId = district.connect.id; row.district = copy(DISTRICT); }
            return copy(row);
          },
          async findUnique({ where, select }) { return project(working.find((row) => match(row, where)), select); },
          async findFirst({ where, select }) {
            const candidates = working.filter((row) => match(row, where)).sort((a, b) => b.createdAt - a.createdAt);
            return project(candidates[0], select);
          },
          async delete(query) { write('delete', query); working = working.filter((row) => !match(row, query.where)); },
        },
      }, 'address.transaction');
      try {
        const result = await callback(tx);
        events.push('transaction.ready');
        if (options.commitGate) await options.commitGate.promise;
        if (options.commitError) throw options.commitError;
        rows = working;
        events.push('transaction.committed');
        return result;
      } catch (error) {
        events.push('transaction.rolled-back');
        throw error;
      }
    },
  }, { events, email: options.email });
  return { ...harness, operations, get rows() { return copy(rows); } };
}
const addressAction = (f, action, patch = { label: 'Updated home' }) => action === 'create'
  ? f.api.createAddress(USER_ID, ADDRESS_INPUT)
  : action === 'update'
    ? f.api.updateAddress(USER_ID, 'address-home-001', patch)
    : f.api.deleteAddress(USER_ID, 'address-home-001');

for (const [action, template] of [['create', 'address_added'], ['update', 'address_updated'], ['delete', 'address_deleted']]) {
  check(`address ${action} waits for transaction commit, then awaits email`, async (t) => {
    const commitGate = deferred();
    const sendGate = deferred();
    const sendStarted = deferred();
    t.after(() => { commitGate.resolve(); sendGate.resolve(); });
    const f = addressFixture(t, {
      commitGate,
      email: { async sendMail() { sendStarted.resolve(); await sendGate.promise; return { messageId: 'address-mail' }; } },
    });
    let settled = false;
    const operation = addressAction(f, action).then((result) => { settled = true; return result; });
    await nextTurn();
    assert.ok(f.events.includes('transaction.ready'));
    assert.equal(f.notices.length, 0);
    assert.equal(settled, false);
    commitGate.resolve();
    await sendStarted.promise;
    await nextTurn();
    assert.equal(settled, false);
    assert.equal(f.notices[0].template, template);
    assert.equal(f.notices[0].userId, USER_ID);
    sendGate.resolve();
    const result = await operation;
    if (action === 'create') assert.equal(result.label, 'Office');
    if (action === 'update') assert.equal(result.label, 'Updated home');
    if (action === 'delete') {
      assert.equal(result.deletedDefaultReassigned, true);
      assert.equal(f.rows.length, 1);
      assert.equal(f.rows[0].isDefault, true);
    }
    ordered(f.events, 'transaction.committed', 'notify.start', `smtp.finish:${OLD_EMAIL}`, 'notify.finish');
    noSensitiveText([f.notices, f.email.mails], [ADDRESS_INPUT.streetAddress, ADDRESS_INPUT.recipientPhone, '17 Fixture Road', 'Use the blue gate']);
  });
  for (const failureStage of ['writeError', 'commitError']) {
    check(`address ${action} ${failureStage} rolls back without notification`, async (t) => {
      const failure = new Error(`Fixture ${failureStage}`);
      const f = addressFixture(t, { [failureStage]: failure });
      const before = f.rows;
      await assert.rejects(addressAction(f, action), (error) => error === failure);
      assert.deepEqual(f.rows, before);
      assert.equal(f.notices.length, 0);
      assert.equal(f.email.rows.length, 0);
      assert.ok(f.events.includes('transaction.rolled-back'));
    });
  }
  check(`address ${action} remains successful if SMTP fails after commit`, async (t) => {
    const f = addressFixture(t, { email: { sendMail: async () => { throw new Error('Fixture SMTP failure'); } } });
    await assert.doesNotReject(addressAction(f, action));
    assert.equal(f.email.rows[0].status, 'FAILED');
    ordered(f.events, 'transaction.committed', 'notify.start');
  });
}

check('first address becomes default and sends one notification', async (t) => {
  const f = addressFixture(t, { rows: [] });
  const result = await f.api.createAddress(USER_ID, ADDRESS_INPUT);
  assert.equal(result.isDefault, true);
  assert.equal(result.recipientPhone, '+256772123456');
  assert.equal(f.notices.length, 1);
});

for (const patch of [{}, { label: 'Home', recipientPhone: '+256 772 123456', districtId: 101, lat: 0.3136 }, { isDefault: true }, { archived: false }]) {
  check(`unchanged address ${JSON.stringify(patch)} suppresses notification`, async (t) => {
    const f = addressFixture(t);
    const result = await f.api.updateAddress(USER_ID, 'address-home-001', patch);
    assert.equal(result.label, 'Home');
    assert.equal(f.notices.length, 0);
    assert.equal(f.email.rows.length, 0);
  });
}

check('archiving the default address reassigns default and notifies once after both writes', async (t) => {
  const f = addressFixture(t);
  const result = await f.api.updateAddress(USER_ID, 'address-home-001', { archived: true });
  assert.equal(result.isDefault, false);
  assert.ok(f.rows[0].archivedAt);
  assert.equal(f.rows[1].isDefault, true);
  assert.equal(f.notices.length, 1);
  ordered(f.events, 'transaction.committed', 'notify.start');
});

check('changing only the default address sends a notification', async (t) => {
  const f = addressFixture(t);
  await f.api.updateAddress(USER_ID, 'address-office-002', { isDefault: true });
  assert.equal(f.rows[0].isDefault, false);
  assert.equal(f.rows[1].isDefault, true);
  assert.equal(f.notices[0].template, 'address_updated');
});

for (const action of ['update', 'delete']) {
  for (const [label, rows, status] of [
    ['another user', [addressRow({ userId: 'different-user' })], 403],
    ['missing address', [], 404],
  ]) {
    check(`address ${action} rejects ${label} before transaction or email`, async (t) => {
      const f = addressFixture(t, { rows });
      await assert.rejects(addressAction(f, action), { status });
      assert.equal(f.events.includes('transaction.begin'), false);
      assert.equal(f.notices.length, 0);
    });
  }
}

for (const action of ['create', 'update']) {
  check(`address ${action} rejects invalid district without email`, async (t) => {
    const f = addressFixture(t, { invalidDistrict: true });
    await assert.rejects(addressAction(f, action, { districtId: 999 }), { status: 422 });
    assert.equal(f.events.includes('transaction.begin'), false);
    assert.equal(f.notices.length, 0);
  });
}

const geo = loadTs('src/lib/geo-africa.ts', {});
const enums = loadTs('src/lib/validation/enums.ts', { '../geo-africa': geo });
const common = loadTs('src/lib/validation/common.ts', { zod, './enums': enums });
const validation = loadTs('src/lib/validation/auth.ts', { zod, './common': common, './enums': enums });

check('registration and second-factor schemas require a valid device identity', () => {
  const registration = {
    name: 'Amina N.', phone: '+256772123456', email: OLD_EMAIL,
    password: CURRENT_PASSWORD, acceptTerms: true,
  };
  assert.equal(validation.registerSchema.safeParse(registration).success, false);
  assert.equal(validation.registerSchema.safeParse({ ...registration, deviceId: 'not-a-uuid' }).success, false);
  assert.equal(validation.registerSchema.safeParse({ ...registration, deviceId: 'B67E3B6A-6E19-4B70-9D51-58E28C56F101', deviceFingerprint: 'abcdef0123456789' }).success, true);
  assert.equal(validation.twoFactorChallengeSchema.safeParse({ provider: 'password', identifier: OLD_EMAIL, password: CURRENT_PASSWORD }).success, false);
  assert.equal(validation.twoFactorChallengeSchema.safeParse({ provider: 'password', identifier: OLD_EMAIL, password: CURRENT_PASSWORD, deviceId: 'B67E3B6A-6E19-4B70-9D51-58E28C56F101' }).success, false);
  assert.equal(validation.twoFactorChallengeSchema.safeParse({ provider: 'password', identifier: OLD_EMAIL, password: CURRENT_PASSWORD, deviceId: 'B67E3B6A-6E19-4B70-9D51-58E28C56F101', deviceFingerprint: 'abcdef0123456789' }).success, true);
});

check('real profile schema leaves omitted locale absent instead of defaulting to English', async (t) => {
  const patch = validation.updateProfileSchema.parse({ name: 'Amina K.' });
  assert.equal(patch.languageCode, undefined);
  assert.equal(Object.hasOwn(patch, 'languageCode'), false);
  const f = profileFixture(t);
  const result = await f.api.updateProfile(USER_ID, patch);
  assert.equal(result.languageCode, 'sw');
  assert.equal(Object.hasOwn(f.writes[0].data, 'languageCode'), false);
  assert.doesNotMatch(f.notices[0].message, /language/);
});

check('real profile schema accepts explicit supported locales and rejects invalid ones', async (t) => {
  for (const languageCode of ['en', 'sw', 'lg']) {
    assert.equal(validation.updateProfileSchema.parse({ languageCode }).languageCode, languageCode);
  }
  assert.equal(validation.updateProfileSchema.safeParse({ languageCode: 'invalid' }).success, false);
  assert.equal(validation.updateProfileSchema.safeParse({ languageCode: null }).success, false);
  const f = profileFixture(t);
  await f.api.updateProfile(USER_ID, validation.updateProfileSchema.parse({ languageCode: 'lg' }));
  assert.deepEqual(f.writes[0].data, { languageCode: 'lg' });
  assert.match(f.notices[0].message, /language/);
});

check('real profile schema normalizes unchanged email and does not reset locale or verification', async (t) => {
  const f = profileFixture(t);
  const patch = validation.updateProfileSchema.parse({ email: ` ${OLD_EMAIL.toUpperCase()} ` });
  await f.api.updateProfile(USER_ID, patch);
  assert.equal(f.writes.length, 0);
  assert.equal(f.notices.length, 0);
  assert.equal(f.user.languageCode, 'sw');
  assert.equal(f.user.emailVerified.toISOString(), VERIFIED_AT.toISOString());
});

const SHOP = {
  id: 'shop-amina-001', ownerId: USER_ID, name: 'Amina Crafts', slug: 'amina-crafts',
  phone: '+256772123456', email: 'shop-contact@example.test', whatsappNumber: null,
  tagline: 'Handmade locally', description: 'Crafts from Kampala', streetAddress: '17 Fixture Road',
  countryId: 1, baseDistrictId: 101, defaultFulfilment: 'SELLER_DELIVERY', dispatchSlaHours: 24,
  status: 'ACTIVE', kycStatus: 'NOT_SUBMITTED', vacationMode: false,
  logoUrl: 'https://images.example.test/old-logo.png', logoPublicId: 'fixture/old-logo',
  bannerUrl: null, bannerPublicId: null,
};

check('shop creation notifies the account owner after shop creation and seller promotion', async (t) => {
  const events = [];
  let saved;
  const f = serviceFixture(t, {
    shop: {
      async findFirst() { return null; },
      async create({ data, select }) { saved = { ...SHOP, ...copy(data) }; events.push('shop.created'); return project(saved, select); },
    },
    district: { async findUnique() { return copy(DISTRICT); } },
    user: { async updateMany(query) { assert.deepEqual(plain(query), { where: { id: USER_ID, role: 'BUYER' }, data: { role: 'SELLER' } }); events.push('seller.promoted'); return { count: 1 }; } },
  }, { events });
  const result = await f.api.createShop(USER_ID, { ...SHOP, country: 'UG' });
  assert.equal(result.name, SHOP.name);
  assert.equal(saved.status, 'PENDING');
  assert.equal(f.notices[0].template, 'seller_account_created');
  assert.equal(f.email.mails[0].to, OLD_EMAIL, 'Notify account email, not public shop contact');
  ordered(events, 'shop.created', 'seller.promoted', 'notify.start', 'notify.finish');
});

function shopFixture(t, options = {}) {
  let shop = { ...SHOP, ...options.shop };
  const events = [];
  const writes = [];
  const f = serviceFixture(t, {
    shop: {
      async update(query) {
        writes.push(plain(query));
        if (options.writeError) throw options.writeError;
        assignDefined(shop, query.data);
        events.push('shop.committed');
        return project(shop, query.select);
      },
    },
  }, { events, email: options.email });
  return { ...f, shops: f.loadShops(), writes, get shop() { return copy(shop); } };
}

function shopClosureFixture(t, options = {}) {
  let shop = { ...SHOP, ...options.shop };
  let archived = 0;
  const database = {
    order: { async count() { return 0; } },
    payout: { async count() { return 0; } },
    async $transaction(callback) {
      const draft = copy(shop);
      if (options.concurrentStatus) draft.status = options.concurrentStatus;
      const result = await callback(strictMocks(t, {
        shop: {
          async update({ where, data, select }) {
            if (where.status?.not && draft.status === where.status.not) throw new FixturePrismaError('P2025');
            assignDefined(draft, data);
            return project(draft, select);
          },
        },
        product: { async updateMany() { archived += 1; return { count: 1 }; } },
      }, 'shop-closure.transaction'));
      shop = draft;
      return result;
    },
  };
  const f = serviceFixture(t, database);
  return { ...f, shops: f.loadShops(), get shop() { return copy(shop); }, get archived() { return archived; } };
}

check('seller closure cannot overwrite a concurrent permanent shop ban', async (t) => {
  const f = shopClosureFixture(t, { concurrentStatus: 'BANNED' });
  await assert.rejects(f.shops.closeShop(f.shop), { status: 409 });
  assert.equal(f.shop.status, 'ACTIVE');
  assert.equal(f.archived, 0);
  assert.equal(f.email.mails.length, 0);
});

check('seller closure archives products only after the shop is conditionally closed', async (t) => {
  const f = shopClosureFixture(t);
  await f.shops.closeShop(f.shop);
  assert.equal(f.shop.status, 'CLOSED');
  assert.equal(f.archived, 1);
  assert.equal(f.email.rows[0].template, 'shop_closed');
});

for (const [name, action, template] of [
  ['details', (f) => f.shops.updateShop(f.shop, { tagline: 'New handmade collection' }), 'shop_updated'],
  ['vacation', (f) => f.shops.setVacationMode(f.shop, true), 'shop_vacation_changed'],
  ['logo', (f) => f.shops.setShopMedia(f.shop, { kind: 'logo', url: 'https://images.example.test/new-logo.png', publicId: 'fixture/new-logo' }), 'shop_media_updated'],
]) {
  check(`shop ${name} change commits before notifying the owner`, async (t) => {
    const f = shopFixture(t);
    await action(f);
    assert.equal(f.notices.length, 1);
    assert.equal(f.notices[0].userId, USER_ID);
    assert.equal(f.notices[0].template, template);
    ordered(f.events, 'shop.committed', 'notify.start', 'notify.finish');
  });
  check(`shop ${name} failed save sends no notification`, async (t) => {
    const f = shopFixture(t, { writeError: new Error('Fixture shop write failure') });
    await assert.rejects(action(f), /shop write failure/);
    assert.equal(f.notices.length, 0);
    assert.equal(f.events.includes('asset.destroy'), false);
  });
}

for (const [name, action] of [
  ['details', (f) => f.shops.updateShop(f.shop, { tagline: SHOP.tagline })],
  ['vacation', (f) => f.shops.setVacationMode(f.shop, false)],
  ['logo', (f) => f.shops.setShopMedia(f.shop, { kind: 'logo', url: SHOP.logoUrl, publicId: SHOP.logoPublicId })],
]) {
  check(`unchanged shop ${name} sends no notification`, async (t) => {
    const f = shopFixture(t);
    await action(f);
    assert.equal(f.notices.length, 0);
    assert.equal(f.email.rows.length, 0);
  });
}

check('a suspended shop cannot disable vacation mode or send a misleading notice', async (t) => {
  const f = shopFixture(t, { shop: { status: 'SUSPENDED', vacationMode: true } });
  await assert.rejects(f.shops.setVacationMode(f.shop, false), { status: 403 });
  assert.equal(f.writes.length, 0);
  assert.equal(f.notices.length, 0);
});

function otpFixture(t, options = {}) {
  const crypto = require('node:crypto');
  const events = [];
  const email = emailFixture(t, { events });
  const secret = 'isolated-test-hmac-key';
  const code = '123456';
  const phone = '+256772123456';
  let user = userRow({ status: 'PENDING_VERIFICATION', phoneVerified: null, emailVerified: null, ...options.user });
  let otp = {
    id: 'otp-fixture', attempts: options.attempts ?? 0, maxAttempts: 5,
    consumedAt: options.consumedAt ?? null, expiresAt: new Date(Date.now() + 600000),
    codeHash: crypto.createHmac('sha256', secret).update(`${phone}:${options.purpose ?? 'LOGIN'}:${code}`).digest('hex'),
    createdAt: new Date(Date.now() - 120000),
  };
  const consumptions = [];
  const sms = [];
  class ApiError extends Error {
    constructor(status, code, message) { super(message); this.status = status; this.code = code; }
  }
  const prisma = strictMocks(t, {
    phoneOtpCode: {
      async create({ data }) { otp = { ...otp, ...copy(data) }; return copy(otp); },
      async findFirst() {
        return options.expired || otp.consumedAt ? null : copy(otp);
      },
      async updateMany({ where, data }) {
        consumptions.push(plain({ where, data }));
        if (options.consumeCount !== undefined && options.consumeCount < 1) return { count: options.consumeCount };
        if (where.consumedAt === null && otp.consumedAt) return { count: 0 };
        if (data.attempts?.increment) otp.attempts += data.attempts.increment;
        assignDefined(otp, { ...data, attempts: undefined });
        events.push('otp.consumed');
        return { count: 1 };
      },
    },
    user: {
      async findUnique() { return copy(user); },
      async update({ where, data }) {
        if (where.status?.notIn?.includes(options.concurrentStatus)) throw new FixturePrismaError('P2025');
        if (options.writeError) throw options.writeError;
        user = assignDefined(user, data);
        events.push('user.committed');
        return copy(user);
      },
    },
  }, 'otp.prisma');
  const api = loadTs('src/lib/otp.ts', {
    'server-only': {}, 'node:crypto': crypto, './prisma': { prisma, Prisma: prismaTypes },
    './env': { env: () => ({ NEXTAUTH_SECRET: secret, NODE_ENV: 'production', OTP_TTL_SECONDS: 600, OTP_RESEND_COOLDOWN_SECONDS: 60, OTP_MAX_ATTEMPTS: 5 }) },
    './phone': { normalisePhone: () => ({ e164: phone }) },
    './ids': { newOtpCode: () => code }, './sms': { sendSms: async (input) => { sms.push(plain(input)); } }, './email': email, './http': { ApiError, tooManyRequests: (message) => Object.assign(new Error(message), { status: 429 }) },
    './auth/device-identity': {
      async assertNoBannedIdentifier() {
        events.push('identity.checked');
        if (options.bannedIdentity) throw Object.assign(new Error('Permanently banned'), { status: 403 });
      },
    },
  }, { Buffer });
  return { api, email, events, params: { phone, code, purpose: options.purpose ?? 'LOGIN' }, consumptions, sms, get user() { return copy(user); }, get otp() { return copy(otp); } };
}

check('first registration OTP activates the phone without pretending it proved the email', async (t) => {
  const f = otpFixture(t, { purpose: 'REGISTER' });
  await f.api.verifyOtp(f.params);
  assert.equal(f.user.status, 'ACTIVE');
  assert.ok(f.user.phoneVerified);
  assert.equal(f.user.emailVerified, null);
  assert.equal(f.email.rows[0].template, 'account_verified');
  assert.equal(f.email.mails.length, 1);
  noSensitiveText(f.email.mails, [f.params.code]);
  ordered(f.events, 'user.committed', 'notification.queued', `smtp.finish:${OLD_EMAIL}`);
});

check('a login OTP cannot activate an unverified registration', async (t) => {
  const f = otpFixture(t);
  await f.api.verifyOtp(f.params);
  assert.equal(f.user.status, 'PENDING_VERIFICATION');
  assert.ok(f.user.phoneVerified);
  assert.equal(f.user.emailVerified, null);
});

for (const purpose of ['LOGIN', 'REGISTER']) {
  check(`${purpose} primary OTP is sent only by SMS so email cannot satisfy both factors`, async (t) => {
    const f = otpFixture(t, { purpose });
    await f.api.requestOtp({ phone: f.params.phone, purpose });
    assert.equal(f.sms.length, 1);
    assert.equal(f.email.mails.length, 0);
  });
}

check('non-authentication OTP may still be copied to email', async (t) => {
  const f = otpFixture(t, { purpose: 'ORDER_CONFIRM' });
  await f.api.requestOtp({ phone: f.params.phone, purpose: 'ORDER_CONFIRM' });
  assert.equal(f.sms.length, 1);
  assert.equal(f.email.mails.length, 1);
});

check('OTP login for an already verified account does not send a change alert for login timestamps', async (t) => {
  const f = otpFixture(t, { user: { status: 'ACTIVE', phoneVerified: VERIFIED_AT, emailVerified: VERIFIED_AT } });
  await f.api.verifyOtp(f.params);
  assert.equal(f.email.mails.length, 0);
});

for (const [label, options, override] of [
  ['wrong code', {}, { code: '999999' }],
  ['expired code', { expired: true }, {}],
  ['failed database save', { writeError: new Error('Fixture save failure') }, {}],
]) {
  check(`OTP ${label} never sends an account-change email`, async (t) => {
    const f = otpFixture(t, options);
    await assert.rejects(f.api.verifyOtp({ ...f.params, ...override }));
    assert.equal(f.email.mails.length, 0);
    assert.equal(f.email.rows.length, 0);
  });
}

check('a primary OTP cannot be consumed by concurrent requests', async (t) => {
  const f = otpFixture(t, { consumeCount: 0 });
  await assert.rejects(f.api.verifyOtp(f.params), { status: 410 });
  assert.equal(f.otp.consumedAt, null);
  assert.equal(f.user.status, 'PENDING_VERIFICATION');
  assert.equal(f.email.mails.length, 0);
});

for (const status of ['SUSPENDED', 'BANNED', 'DELETED']) {
  check(`OTP verification cannot reactivate a concurrently ${status.toLowerCase()} account`, async (t) => {
    const f = otpFixture(t, { concurrentStatus: status });
    await assert.rejects(f.api.verifyOtp(f.params), { status: 403 });
    assert.equal(f.user.status, 'PENDING_VERIFICATION');
    assert.equal(f.email.mails.length, 0);
  });
}

function authFixture(t, options = {}) {
  const events = [];
  const challengeReads = [];
  const createdChallenges = [];
  const email = emailFixture(t, { events, config: options.emailConfig });
  const crypto = require('node:crypto');
  const secret = 'isolated-auth-fixture-key';
  let user = userRow({ status: 'ACTIVE', failedLoginCount: 7, lockedUntil: null, ...options.user });
  const prisma = strictMocks(t, {
    user: {
      async findUnique() { return copy(user); },
      async update({ data }) {
        if (options.writeError) throw options.writeError;
        user = assignDefined(user, data);
        events.push('user.committed');
        return copy(user);
      },
    },
    twoFactorChallenge: {
      async findFirst({ where }) { challengeReads.push(plain(where)); return options.latestChallenge ?? null; },
      async create({ data }) {
        events.push('challenge.created');
        const row = { id: `challenge-fixture-${createdChallenges.length + 1}`, ...copy(data) };
        createdChallenges.push(row);
        return copy(row);
      },
      async update({ data }) { events.push('challenge.consumed'); return copy(data); },
    },
  }, 'auth.prisma');
  const api = loadTs('src/lib/services/two-factor.ts', {
    'server-only': {}, 'node:crypto': crypto, '../prisma': { prisma, Prisma: prismaTypes },
    '../env': { env: () => ({
      NEXTAUTH_SECRET: secret, NODE_ENV: 'production', OTP_TTL_SECONDS: 600,
      OTP_RESEND_COOLDOWN_SECONDS: 60, OTP_MAX_ATTEMPTS: 5,
    }) },
    '../ids': { newOtpCode: () => '123456' },
    '../phone': { tryNormalisePhone: () => ({ ok: false }) },
    '../auth/password': { verifyPassword: async () => Boolean(options.validPassword) },
    '../auth/device-identity': {
      deviceHashes: (input) => ({ deviceHash: 'device-hash', fingerprintHash: input.deviceFingerprint ? `fingerprint-${input.deviceFingerprint}` : 'fingerprint-hash' }),
      assertNoBannedIdentifier: async () => {
        events.push('identity.checked');
        if (options.bannedIdentity) throw Object.assign(new Error('Permanently banned'), { status: 403 });
      },
      recordAccountIdentity: async () => { events.push('identity.recorded'); },
    },
    '../email': email,
    '../http': {
      ApiError: class ApiError extends Error { constructor(status, code, message) { super(message); this.status = status; this.code = code; } },
      unauthorized: (message) => Object.assign(new Error(message), { status: 401 }),
      forbidden: (message) => Object.assign(new Error(message), { status: 403 }),
      notFound: (message) => Object.assign(new Error(message), { status: 404 }),
      serviceUnavailable: (message) => Object.assign(new Error(message), { status: 503 }),
      tooManyRequests: (message) => Object.assign(new Error(message), { status: 429 }),
    },
  }, { Buffer });
  return {
    email, events, challengeReads, createdChallenges,
    login: (device = { deviceId: 'fixture-device-id' }) => api.issuePasswordChallenge({ identifier: OLD_EMAIL, password: CURRENT_PASSWORD, device }),
    phoneLogin: (device = { deviceId: 'fixture-device-id' }) => api.issueChallengeForVerifiedUser(USER_ID, device),
  };
}

check('pending registration cannot request a password second-factor challenge', async (t) => {
  const f = authFixture(t, { user: { status: 'PENDING_VERIFICATION' }, validPassword: true });
  await assert.rejects(f.login(), { status: 401 });
  assert.equal(f.email.mails.length, 0);
  assert.equal(f.events.includes('challenge.created'), false);
});

check('a pending registration can recover through a phone-bound second-factor challenge', async (t) => {
  const f = authFixture(t, { user: { status: 'PENDING_VERIFICATION', emailVerified: null } });
  const ticket = await f.phoneLogin();
  assert.equal(ticket.challengeId, 'challenge-fixture-1');
  assert.equal(f.createdChallenges[0].provider, 'phone-otp');
  assert.equal(f.challengeReads[0].provider, 'phone-otp');
  assert.equal(f.email.rows[0].template, 'two_factor');
});

check('a suspended account cannot recover through the phone second-factor path', async (t) => {
  const f = authFixture(t, { user: { status: 'SUSPENDED' } });
  await assert.rejects(f.phoneLogin(), { status: 401 });
  assert.equal(f.email.mails.length, 0);
});

check('second-factor cooldown lookup is scoped to the full device identity', async (t) => {
  const f = authFixture(t, { validPassword: true });
  await f.login({ deviceId: 'fixture-device-id', deviceFingerprint: 'abcdef0123456789' });
  assert.deepEqual(f.challengeReads[0], {
    userId: USER_ID,
    provider: 'password',
    deviceHash: 'device-hash',
    fingerprintHash: 'fingerprint-abcdef0123456789',
  });
});

check('crossing the failed-login threshold emails the owner after the lock is saved', async (t) => {
  const f = authFixture(t);
  await assert.rejects(f.login(), { status: 401 });
  assert.equal(f.email.rows[0].template, 'account_locked');
  noSensitiveText(f.email.mails, [CURRENT_PASSWORD]);
  ordered(f.events, 'user.committed', 'notification.queued');
});

for (const [label, options] of [
  ['ordinary failed login', { user: { failedLoginCount: 0 } }],
  ['already locked account', { user: { lockedUntil: new Date(Date.now() + 60000) } }],
  ['ordinary successful login', { validPassword: true }],
]) {
  check(`${label} does not produce duplicate account-change email`, async (t) => {
    const f = authFixture(t, options);
    await f.login().catch(() => {});
    assert.equal(f.email.rows.some((row) => row.template === 'account_locked'), false);
  });
}

check('password primary credential never creates a NextAuth session without second-factor consumption', async () => {
  const consumeCalls = [];
  const { authOptions } = loadTs('src/lib/auth/options.ts', {
    'server-only': {}, 'next-auth/providers/credentials': (config) => config,
    '../env': { env: () => ({ NEXTAUTH_SECRET: 'fixture' }) },
    '../prisma': { prisma: {} },
    './device-identity': { isBannedHash: async () => false },
    '../services/two-factor': { consumeTwoFactorChallenge: async (input) => {
      consumeCalls.push(copy(input));
      return { id: USER_ID, role: 'BUYER', name: 'Buyer', phone: '+256772123456', email: OLD_EMAIL, deviceHash: 'device-hash', fingerprintHash: null };
    } },
  });
  for (const provider of authOptions.providers) {
    assert.deepEqual(Object.keys(provider.credentials), ['challengeId', 'code', 'deviceId', 'deviceFingerprint']);
  }
  assert.equal(await authOptions.providers[1].authorize({ identifier: OLD_EMAIL, password: CURRENT_PASSWORD }), null);
  assert.equal(consumeCalls.length, 0);
  const credentials = { challengeId: 'challenge-fixture', code: '123456', deviceId: 'fixture-device' };
  await authOptions.providers[0].authorize(credentials);
  await authOptions.providers[1].authorize(credentials);
  assert.deepEqual(consumeCalls.map((call) => call.provider), ['phone-otp', 'password']);
});

check('a banned device session is expired and guarded session resolution rejects it', async (t) => {
  const { authOptions } = loadTs('src/lib/auth/options.ts', {
    'server-only': {}, 'next-auth/providers/credentials': (config) => config,
    '../env': { env: () => ({ NEXTAUTH_SECRET: 'fixture' }) },
    '../prisma': { prisma: strictMocks(t, {}, 'auth-options.prisma') },
    './device-identity': { isBannedHash: async () => true },
    '../services/two-factor': { consumeTwoFactorChallenge: async () => null },
  });
  const session = await authOptions.callbacks.session({
    session: { user: { id: USER_ID }, expires: '2099-01-01T00:00:00.000Z' },
    token: { uid: USER_ID, deviceHash: 'banned-device', role: 'BUYER' },
  });
  assert.equal(session.expires, new Date(0).toISOString());
});

check('an approved account closure expires the existing JWT session on its next read', async (t) => {
  const { authOptions } = loadTs('src/lib/auth/options.ts', {
    'server-only': {}, 'next-auth/providers/credentials': (config) => config,
    '../env': { env: () => ({ NEXTAUTH_SECRET: 'fixture' }) },
    '../prisma': { prisma: strictMocks(t, {
      user: { async findUnique({ where }) { assert.equal(where.id, USER_ID); return { status: 'DELETED' }; } },
    }, 'closed-session.prisma') },
    './device-identity': { isBannedHash: async () => false },
    '../services/two-factor': { consumeTwoFactorChallenge: async () => null },
  });
  const session = await authOptions.callbacks.session({
    session: { user: { id: USER_ID }, expires: '2099-01-01T00:00:00.000Z' },
    token: { uid: USER_ID, role: 'BUYER' },
  });
  assert.equal(session.expires, new Date(0).toISOString());
});

check('an undelivered second-factor challenge is consumed so the cooldown cannot trap sign-in', async (t) => {
  const f = authFixture(t, { validPassword: true, emailConfig: { SMTP_HOST: '' } });
  await assert.rejects(f.login(), { status: 503 });
  ordered(f.events, 'challenge.created', 'challenge.consumed');
});

function twoFactorConsumeFixture(t, options = {}) {
  const crypto = require('node:crypto');
  const secret = 'second-factor-fixture-secret';
  const device = { deviceId: 'B67E3B6A-6E19-4B70-9D51-58E28C56F101', deviceFingerprint: 'abcdef0123456789' };
  const digest = (value) => crypto.createHmac('sha256', secret).update(`DEVICE:${value}`).digest('hex');
  let user = userRow({ status: 'ACTIVE', failedLoginCount: 2, lockedUntil: null, ...options.user });
  let challenge = {
    id: 'challenge-fixture-0000000001', userId: USER_ID, provider: options.challengeProvider ?? 'password', email: OLD_EMAIL,
    codeHash: crypto.createHmac('sha256', secret).update(`2fa:${USER_ID}:${OLD_EMAIL}:123456`).digest('hex'),
    attempts: options.attempts ?? 0, maxAttempts: options.maxAttempts ?? 5,
    deviceHash: digest(device.deviceId), fingerprintHash: digest(device.deviceFingerprint),
    expiresAt: options.expiresAt ?? new Date(Date.now() + 600000), consumedAt: options.consumedAt ?? null,
    createdAt: options.createdAt ?? new Date(),
  };
  const updates = [];
  const resends = [];
  const identities = [];
  const prisma = strictMocks(t, {
    user: {
      async findUnique() { return copy(user); },
      async update({ where, data }) {
        if (options.concurrentStatus) user.status = options.concurrentStatus;
        if (where.status?.in && !where.status.in.includes(user.status)) throw new FixturePrismaError('P2025');
        updates.push(plain(data));
        user = assignDefined(user, data);
        return copy(user);
      },
    },
    twoFactorChallenge: {
      async findUnique() { return copy(challenge); },
      async update({ data }) {
        if (typeof data.attempts === 'number') challenge.attempts = data.attempts;
        else if (data.attempts?.increment) challenge.attempts += data.attempts.increment;
        const rest = { ...data };
        delete rest.attempts;
        assignDefined(challenge, rest);
        return copy(challenge);
      },
      async updateMany({ where, data }) {
        if (data.createdAt) {
          resends.push(plain({ where, data }));
          const live = challenge.consumedAt === null && challenge.expiresAt > new Date() && challenge.attempts < challenge.maxAttempts;
          const count = options.resendCount ?? (live ? 1 : 0);
          if (count === 1) challenge = assignDefined(challenge, data);
          return { count };
        }
        assert.equal(where.consumedAt, null);
        assert.equal(where.deviceHash, digest(device.deviceId));
        const count = options.consumeCount ?? 1;
        if (count === 1) challenge.consumedAt = data.consumedAt;
        return { count };
      },
    },
  }, 'two-factor.prisma');
  const email = emailFixture(t);
  const api = loadTs('src/lib/services/two-factor.ts', {
    'server-only': {}, 'node:crypto': crypto, '../prisma': { prisma, Prisma: prismaTypes },
    '../env': { env: () => ({ NEXTAUTH_SECRET: secret, NODE_ENV: 'production', OTP_TTL_SECONDS: 600, OTP_RESEND_COOLDOWN_SECONDS: 60, OTP_MAX_ATTEMPTS: 5 }) },
    '../ids': { newOtpCode: () => '654321' },
    '../phone': { tryNormalisePhone: () => ({ ok: false }) },
    '../auth/password': { verifyPassword: async () => true },
    '../auth/device-identity': {
      deviceHashes: (input) => ({ deviceHash: digest(input.deviceId), fingerprintHash: input.deviceFingerprint ? digest(input.deviceFingerprint) : null }),
      assertNoBannedIdentifier: async () => { if (options.bannedIdentity) throw Object.assign(new Error('Permanently banned'), { status: 403 }); },
      recordAccountIdentity: async (userId, input) => { identities.push({ userId, input: copy(input) }); },
    },
    '../email': email,
    '../http': {
      ApiError: class ApiError extends Error { constructor(status, code, message) { super(message); this.status = status; this.code = code; } },
      unauthorized: (message) => Object.assign(new Error(message), { status: 401 }),
      forbidden: (message) => Object.assign(new Error(message), { status: 403 }),
      notFound: (message) => Object.assign(new Error(message), { status: 404 }),
      serviceUnavailable: (message) => Object.assign(new Error(message), { status: 503 }),
      tooManyRequests: (message) => Object.assign(new Error(message), { status: 429 }),
    },
  }, { Buffer });
  return {
    api, device, updates, resends, identities, email,
    consume: (code = '123456', boundDevice = device, provider = challenge.provider) => api.consumeTwoFactorChallenge({ provider, challengeId: challenge.id, code, device: boundDevice }),
    get challenge() { return copy(challenge); },
    get user() { return copy(user); },
  };
}

check('a correct second-factor code proves the current email address', async (t) => {
  const f = twoFactorConsumeFixture(t, { user: { emailVerified: null } });
  await f.consume();
  assert.ok(f.user.emailVerified);
});

check('phone plus email verification activates a pending registration without a password', async (t) => {
  const f = twoFactorConsumeFixture(t, {
    challengeProvider: 'phone-otp',
    user: { status: 'PENDING_VERIFICATION', emailVerified: null },
  });
  const verified = await f.consume('123456', f.device, 'phone-otp');
  assert.equal(verified.id, USER_ID);
  assert.equal(f.user.status, 'ACTIVE');
  assert.ok(f.user.emailVerified);
  assert.ok(f.user.lastLoginAt);
});

check('a second-factor challenge cannot switch sign-in providers', async (t) => {
  const f = twoFactorConsumeFixture(t, { challengeProvider: 'phone-otp' });
  await assert.rejects(f.consume('123456', f.device, 'password'), { status: 403 });
  assert.equal(f.challenge.consumedAt, null);
  assert.equal(f.identities.length, 0);
});

check('a concurrent permanent ban cannot be overwritten by second-factor completion', async (t) => {
  const f = twoFactorConsumeFixture(t, { concurrentStatus: 'BANNED' });
  await assert.rejects(f.consume(), { status: 401 });
  assert.equal(f.user.status, 'BANNED');
  assert.equal(f.user.lastLoginAt, undefined);
});

check('a correct device-bound second-factor code is consumed once and completes login', async (t) => {
  const f = twoFactorConsumeFixture(t);
  const verified = await f.consume();
  assert.equal(verified.id, USER_ID);
  assert.ok(f.challenge.consumedAt);
  assert.equal(f.identities.length, 1);
  assert.equal(f.user.failedLoginCount, 0);
  assert.equal(f.user.lockedUntil, null);
  assert.ok(f.user.lastLoginAt);
  await assert.rejects(f.consume(), { status: 401 });
});

for (const [label, options, code, status] of [
  ['wrong code', {}, '999999', 401],
  ['expired code', { expiresAt: new Date(Date.now() - 1000) }, '123456', 401],
  ['consumed code', { consumedAt: new Date() }, '123456', 401],
  ['exhausted attempts', { attempts: 5 }, '123456', 429],
  ['banned identifier', { bannedIdentity: true }, '123456', 403],
  ['stale email after account email change', { user: { email: NEW_EMAIL } }, '123456', 401],
  ['concurrent consumption', { consumeCount: 0 }, '123456', 401],
]) {
  check(`second-factor ${label} cannot complete sign-in`, async (t) => {
    const f = twoFactorConsumeFixture(t, options);
    await assert.rejects(f.consume(code), { status });
    assert.equal(f.identities.length, 0);
    assert.equal(f.user.lastLoginAt, undefined);
  });
}

check('a second-factor challenge cannot be consumed by another device', async (t) => {
  const f = twoFactorConsumeFixture(t);
  await assert.rejects(f.consume('123456', { deviceId: 'C77E3B6A-6E19-4B70-9D51-58E28C56F101', deviceFingerprint: 'abcdef0123456789' }), { status: 403 });
  assert.equal(f.challenge.consumedAt, null);
  assert.equal(f.identities.length, 0);
});

check('a pending registration can resend its phone-bound email challenge without activating early', async (t) => {
  const f = twoFactorConsumeFixture(t, {
    challengeProvider: 'phone-otp',
    user: { status: 'PENDING_VERIFICATION', emailVerified: null },
    createdAt: new Date(Date.now() - 120000),
  });
  await f.api.resendTwoFactorChallenge({ challengeId: f.challenge.id, device: f.device });
  assert.equal(f.user.status, 'PENDING_VERIFICATION');
  assert.equal(f.user.emailVerified, null);
  assert.equal(f.email.rows[0].template, 'two_factor');
});

check('second-factor resend enforces cooldown and the original device', async (t) => {
  const cooling = twoFactorConsumeFixture(t);
  await assert.rejects(cooling.api.resendTwoFactorChallenge({ challengeId: cooling.challenge.id, device: cooling.device }), { status: 429 });
  const f = twoFactorConsumeFixture(t, { createdAt: new Date(Date.now() - 120000), attempts: 4 });
  const ticket = await f.api.resendTwoFactorChallenge({ challengeId: f.challenge.id, device: f.device });
  assert.equal(ticket.devCode, undefined);
  assert.equal(f.challenge.attempts, 0);
  assert.notEqual(f.challenge.codeHash, require('node:crypto').createHmac('sha256', 'second-factor-fixture-secret').update(`2fa:${USER_ID}:${OLD_EMAIL}:123456`).digest('hex'));
  assert.equal(f.email.rows[0].template, 'two_factor');
  await assert.rejects(f.api.resendTwoFactorChallenge({ challengeId: f.challenge.id, device: { ...f.device, deviceId: 'C77E3B6A-6E19-4B70-9D51-58E28C56F101' } }), { status: 403 });
});

for (const [label, options] of [
  ['consumed', { consumedAt: new Date() }],
  ['expired', { expiresAt: new Date(Date.now() - 1000) }],
  ['exhausted', { attempts: 5 }],
  ['stale email', { user: { email: NEW_EMAIL } }],
]) {
  check(`second-factor resend rejects a ${label} ticket without reviving it`, async (t) => {
    const f = twoFactorConsumeFixture(t, { createdAt: new Date(Date.now() - 120000), ...options });
    const before = f.challenge;
    await assert.rejects(f.api.resendTwoFactorChallenge({ challengeId: f.challenge.id, device: f.device }), { status: 401 });
    assert.equal(f.resends.length, label === 'stale email' ? 0 : 1);
    assert.deepEqual(f.challenge, before);
    assert.equal(f.email.mails.length, 0);
  });
}

check('production second-factor tickets never expose the emailed code', async (t) => {
  const f = authFixture(t, { validPassword: true });
  const ticket = await f.login();
  assert.equal(ticket.devCode, undefined);
  assert.equal(f.email.rows[0].template, 'two_factor');
  assert.equal(JSON.stringify(f.email.mails).includes(CURRENT_PASSWORD), false);
});

function moderationFixture(t, options = {}) {
  const events = [];
  const snapshots = [];
  const audits = [];
  const bannedShopUpdates = [];
  let user = userRow({ status: 'PENDING_VERIFICATION', phoneVerified: null, emailVerified: null, ...options.user });
  let shop = options.shop ? { ...SHOP, ...options.shop } : null;
  const database = {
    user: { async findUnique({ select }) { return project(user, select); } },
    shop: { async findUnique({ select }) { return project(shop, select); } },
    order: { async count() { return options.openOrders ?? 0; } },
    notification: { async create() { return { id: 'in-app-status' }; } },
    async $transaction(callback) {
      const draftUser = copy(user);
      const draftShop = shop ? copy(shop) : null;
      if (options.concurrentStatus) draftUser.status = options.concurrentStatus;
      if (options.concurrentShopStatus && draftShop) draftShop.status = options.concurrentShopStatus;
      if (options.concurrentEmail) draftUser.email = options.concurrentEmail;
      const result = await callback(strictMocks(t, {
        user: {
          async update({ where, data, select }) {
            if (where.status?.not && draftUser.status === where.status.not) throw new FixturePrismaError('P2025');
            if (where.status?.notIn?.includes(draftUser.status)) throw new FixturePrismaError('P2025');
            assignDefined(draftUser, data);
            return project(draftUser, select);
          },
        },
        shop: {
          async findMany({ where, select }) {
            if (!draftShop || draftShop.ownerId !== where.ownerId || draftShop.status === where.status.not) return [];
            return [project(draftShop, select)];
          },
          async updateMany({ where, data }) {
            if (!draftShop || draftShop.ownerId !== where.ownerId || draftShop.status === where.status.not) return { count: 0 };
            bannedShopUpdates.push(plain({ where, data }));
            assignDefined(draftShop, data);
            events.push('shop.banned');
            return { count: 1 };
          },
          async update({ where, data, select }) {
            if (where.status?.not && draftShop.status === where.status.not) throw new FixturePrismaError('P2025');
            assignDefined(draftShop, data);
            return project(draftShop, select);
          },
        },
        auditLog: { async create({ data }) { audits.push(plain(data)); return {}; } },
        notification: { async create() { return {}; } },
      }, 'moderation.transaction'));
      if (options.commitError) throw options.commitError;
      user = draftUser;
      shop = draftShop;
      events.push('transaction.committed');
      return result;
    },
  };
  const f = serviceFixture(t, database, {
    events,
    email: options.email,
    snapshotBan: (input) => snapshots.push(input),
  });
  return { ...f, moderation: f.loadModeration(), snapshots, audits, bannedShopUpdates, get user() { return copy(user); }, get shop() { return copy(shop); } };
}

check('admin verification sends a single email only after its audit transaction commits', async (t) => {
  const f = moderationFixture(t);
  const result = await f.moderation.verifyUserByAdmin(USER_ID, { actorId: 'admin-fixture' });
  assert.equal(result.status, 'ACTIVE');
  assert.equal(f.email.rows[0].template, 'account_verified');
  assert.equal(f.email.mails.length, 1);
  ordered(f.events, 'transaction.committed', 'notify.start', 'notify.finish');
});

check('failed admin verification transaction never emails the user', async (t) => {
  const f = moderationFixture(t, { commitError: new Error('Fixture rollback') });
  await assert.rejects(f.moderation.verifyUserByAdmin(USER_ID, { actorId: 'admin-fixture' }), /rollback/);
  assert.equal(f.email.mails.length, 0);
});

check('repeated admin verification rejects without a duplicate email', async (t) => {
  const f = moderationFixture(t, { user: { status: 'ACTIVE', phoneVerified: VERIFIED_AT, emailVerified: VERIFIED_AT } });
  await assert.rejects(f.moderation.verifyUserByAdmin(USER_ID, { actorId: 'admin-fixture' }), { status: 409 });
  assert.equal(f.email.mails.length, 0);
});

for (const status of ['ACTIVE', 'SUSPENDED', 'BANNED']) {
  check(`admin changing status to ${status} sends email after commit and survives SMTP failure`, async (t) => {
    const f = moderationFixture(t, { email: { sendMail: async () => { throw new Error('Fixture SMTP failure'); } } });
    const result = await f.moderation.setUserStatus(USER_ID, { status, reason: 'Fixture policy decision', actorId: 'admin-fixture' });
    assert.equal(result.status, status);
    assert.equal(f.email.rows[0].template, `user_${status.toLowerCase()}`);
    assert.equal(f.email.rows[0].status, 'FAILED');
    if (status === 'BANNED') ordered(f.events, 'ban.snapshotted', 'transaction.committed', 'notify.start');
    else ordered(f.events, 'transaction.committed', 'notify.start');
  });
}

check('unchanged admin account status sends no email', async (t) => {
  const f = moderationFixture(t, { user: { status: 'ACTIVE' } });
  await f.moderation.setUserStatus(USER_ID, { status: 'ACTIVE', actorId: 'admin-fixture' });
  assert.equal(f.email.mails.length, 0);
});

check('a permanently banned account cannot be restored by an admin', async (t) => {
  const f = moderationFixture(t, { user: { status: 'BANNED', bannedAt: new Date() } });
  await assert.rejects(f.moderation.setUserStatus(USER_ID, { status: 'ACTIVE', actorId: 'admin-fixture' }), { status: 409 });
  assert.equal(f.email.mails.length, 0);
  assert.equal(f.events.includes('transaction.committed'), false);
});

check('a permanent account ban requires a reason and staff accounts cannot be suspended', async (t) => {
  const noReason = moderationFixture(t);
  await assert.rejects(noReason.moderation.setUserStatus(USER_ID, { status: 'BANNED', actorId: 'admin-fixture' }), { status: 422 });
  assert.equal(noReason.email.mails.length, 0);
  const staff = moderationFixture(t, { user: { role: 'SUPER_ADMIN', status: 'ACTIVE' } });
  await assert.rejects(staff.moderation.setUserStatus(USER_ID, { status: 'SUSPENDED', actorId: 'admin-fixture' }), { status: 422 });
  assert.equal(staff.email.mails.length, 0);
});

check('a stale admin request cannot restore a concurrently banned account', async (t) => {
  const f = moderationFixture(t, { user: { status: 'ACTIVE' }, concurrentStatus: 'BANNED' });
  await assert.rejects(f.moderation.setUserStatus(USER_ID, { status: 'ACTIVE', actorId: 'admin-fixture' }), { status: 409 });
  assert.equal(f.events.includes('transaction.committed'), false);
  assert.equal(f.email.mails.length, 0);
});

check('admin verification cannot reactivate a concurrently banned or suspended account', async (t) => {
  for (const status of ['BANNED', 'SUSPENDED']) {
    const f = moderationFixture(t, { concurrentStatus: status });
    await assert.rejects(f.moderation.verifyUserByAdmin(USER_ID, { actorId: 'admin-fixture' }), { status: 422 });
    assert.equal(f.events.includes('transaction.committed'), false);
    assert.equal(f.email.mails.length, 0);
  }
});

check('an account ban snapshots the identifiers current inside its transaction', async (t) => {
  const f = moderationFixture(t, { user: { status: 'ACTIVE' }, concurrentEmail: NEW_EMAIL });
  await f.moderation.setUserStatus(USER_ID, { status: 'BANNED', reason: 'Fixture fraud review', actorId: 'admin-fixture' });
  assert.equal(f.snapshots.length, 1);
  assert.equal(f.snapshots[0].input.email, NEW_EMAIL);
});

check('a permanent account ban atomically closes every owned shop and records why', async (t) => {
  const f = moderationFixture(t, { user: { status: 'ACTIVE' }, shop: { status: 'ACTIVE', kycStatus: 'APPROVED' } });
  await f.moderation.setUserStatus(USER_ID, { status: 'BANNED', reason: 'Fixture fraud review', actorId: 'admin-fixture' });
  assert.equal(f.user.status, 'BANNED');
  assert.equal(f.shop.status, 'BANNED');
  assert.equal(f.shop.vacationMode, false);
  assert.match(f.shop.banReason, /Owner account permanently banned/);
  assert.equal(f.bannedShopUpdates.length, 1);
  assert.ok(f.audits.some((row) => row.entity === 'SHOP' && row.action === 'SHOP_BAN' && row.entityId === SHOP.id));
  ordered(f.events, 'ban.snapshotted', 'shop.banned', 'transaction.committed');
});

check('a rolled-back account ban never leaves an owned shop closed', async (t) => {
  const f = moderationFixture(t, {
    user: { status: 'ACTIVE' },
    shop: { status: 'ACTIVE', kycStatus: 'APPROVED' },
    commitError: new Error('Fixture rollback'),
  });
  await assert.rejects(f.moderation.setUserStatus(USER_ID, { status: 'BANNED', reason: 'Fixture fraud review', actorId: 'admin-fixture' }), /rollback/);
  assert.equal(f.user.status, 'ACTIVE');
  assert.equal(f.shop.status, 'ACTIVE');
  assert.equal(f.email.mails.length, 0);
});

check('a stale admin request cannot overwrite a concurrent permanent shop ban', async (t) => {
  const f = moderationFixture(t, { shop: { status: 'ACTIVE', kycStatus: 'APPROVED' }, concurrentShopStatus: 'BANNED' });
  await assert.rejects(f.moderation.setShopStatusByAdmin(SHOP.id, { status: 'ACTIVE', actorId: 'admin-fixture' }), { status: 409 });
  assert.equal(f.shop.status, 'ACTIVE');
  assert.equal(f.events.includes('transaction.committed'), false);
  assert.equal(f.email.mails.length, 0);
});

check('a banned email or device cannot be adopted through a profile email change', async (t) => {
  const f = profileFixture(t, { bannedIdentity: true });
  await assert.rejects(f.api.updateProfile(USER_ID, { email: NEW_EMAIL, currentPassword: CURRENT_PASSWORD }), { status: 403 });
  assert.equal(f.writes.length, 0);
  assert.equal(f.email.mails.length, 0);
});

check('a concurrent account ban blocks an in-flight profile update', async (t) => {
  const f = profileFixture(t, { concurrentStatus: 'BANNED' });
  await assert.rejects(f.api.updateProfile(USER_ID, { email: NEW_EMAIL, currentPassword: CURRENT_PASSWORD }), { status: 409 });
  assert.equal(f.user.email, OLD_EMAIL);
  assert.equal(f.email.mails.length, 0);
});

function shopReviewFixture(t, options = {}) {
  let shop = {
    id: SHOP.id, name: SHOP.name, ownerId: USER_ID, ownerEmail: OLD_EMAIL,
    status: options.status ?? 'ACTIVE', negativeReviewCount: options.previousNegative ?? 9,
  };
  const writes = [];
  const audits = [];
  const notifications = [];
  const locks = [];
  const counts = [];
  const tx = strictMocks(t, {
    async $queryRaw(query) {
      locks.push(query.values);
      assert.match(query.text, /FOR UPDATE OF s/);
      assert.equal(query.values[0], SHOP.id);
      return [copy(shop)];
    },
    review: {
      async aggregate({ where }) {
        assert.equal(where.targetType, 'SHOP');
        assert.equal(where.status, 'PUBLISHED');
        return { _avg: { rating: options.average ?? 2 }, _count: { _all: options.ratingCount ?? 10 } };
      },
      async count({ where }) {
        counts.push(plain(where));
        return options.negative ?? 10;
      },
    },
    shop: {
      async update({ data }) {
        writes.push(plain(data));
        assignDefined(shop, data);
        return copy(shop);
      },
    },
    auditLog: { async create({ data }) { audits.push(plain(data)); return copy(data); } },
    notification: { async create({ data }) { notifications.push(plain(data)); return copy(data); } },
  }, 'reviews.transaction');
  const Decimal = class Decimal {
    constructor(value) { this.value = value; }
    toDecimalPlaces(places) { return Number(this.value.toFixed(places)); }
  };
  const api = loadTs('src/lib/services/reviews.ts', {
    'server-only': {},
    '../prisma': { prisma: {}, Prisma: { Decimal, ...prismaTypes, sql: (strings, ...values) => ({ text: strings.join('?'), values }) } },
    '../http': {
      notFound: (message) => Object.assign(new Error(message), { status: 404 }),
      forbidden: (message) => Object.assign(new Error(message), { status: 403 }),
      conflict: (message) => Object.assign(new Error(message), { status: 409 }),
      unprocessable: (message) => Object.assign(new Error(message), { status: 422 }),
    },
    '../email': { notifyAccountChange: async () => {} },
  });
  return { api, tx, writes, audits, notifications, locks, counts, get shop() { return copy(shop); } };
}

check('the tenth published negative shop review permanently bans the shop with a system audit', async (t) => {
  const f = shopReviewFixture(t);
  const notice = await f.api.recalculateShopRating(f.tx, SHOP.id);
  assert.equal(notice.bannedNow, true);
  assert.equal(f.shop.status, 'BANNED');
  assert.equal(f.shop.negativeReviewCount, 10);
  assert.equal(f.shop.vacationMode, false);
  assert.ok(f.shop.bannedAt);
  assert.equal(f.audits.length, 1);
  assert.equal(f.audits[0].actorId, null);
  assert.equal(f.audits[0].action, 'SHOP_BAN');
  assert.equal(f.notifications[0].template, 'shop_banned');
  assert.equal(f.locks.length, 1);
  assert.deepEqual(f.counts[0], { shopId: SHOP.id, targetType: 'SHOP', status: 'PUBLISHED', rating: { lte: 2 } });
});

check('nine negative shop reviews do not ban a shop', async (t) => {
  const f = shopReviewFixture(t, { negative: 9, previousNegative: 8, ratingCount: 9 });
  const notice = await f.api.recalculateShopRating(f.tx, SHOP.id);
  assert.equal(notice.bannedNow, false);
  assert.equal(f.shop.status, 'ACTIVE');
  assert.equal(f.shop.negativeReviewCount, 9);
  assert.equal(f.audits.length, 0);
  assert.equal(f.notifications.length, 0);
});

check('removing negative reviews never restores an automatically banned shop', async (t) => {
  const f = shopReviewFixture(t, { status: 'BANNED', negative: 0, previousNegative: 10, ratingCount: 0, average: null });
  const notice = await f.api.recalculateShopRating(f.tx, SHOP.id);
  assert.equal(notice.bannedNow, false);
  assert.equal(f.shop.status, 'BANNED');
  assert.equal(f.shop.negativeReviewCount, 0);
  assert.equal(Object.hasOwn(f.writes[0], 'bannedAt'), false);
  assert.equal(f.audits.length, 0);
});

function createReviewFixture(t, options = {}) {
  const creations = [];
  const locks = [];
  const Decimal = class Decimal {
    constructor(value) { this.value = value; }
    toDecimalPlaces(places) { return Number(this.value.toFixed(places)); }
  };
  const shop = {
    id: SHOP.id, name: SHOP.name, ownerId: 'seller-other', ownerEmail: 'seller@example.test',
    status: options.shopStatus ?? 'ACTIVE', negativeReviewCount: 0,
  };
  const tx = strictMocks(t, {
    async $queryRaw(query) {
      locks.push(plain(query));
      if (query.text.includes('FOR UPDATE OF s')) return [copy(shop)];
      return [{ status: options.transactionShopStatus ?? shop.status }];
    },
    review: {
      async create({ data }) {
        creations.push(plain(data));
        if (options.uniqueViolation) throw new FixturePrismaError('P2002');
        return {
          ...copy(data), id: 'review-fixture', helpfulCount: 0, sellerReply: null,
          sellerRepliedAt: null, createdAt: new Date(),
          user: { id: USER_ID, name: 'Amina N.', avatarUrl: null },
        };
      },
      async aggregate() { return { _avg: { rating: 2 }, _count: { _all: 1 } }; },
      async count() { return 1; },
    },
    product: { async update() { return {}; } },
    shop: { async update({ data }) { assignDefined(shop, data); return copy(shop); } },
    auditLog: { async create() { return {}; } },
    notification: { async create() { return {}; } },
  }, 'create-review.transaction');
  const prisma = strictMocks(t, {
    product: {
      async findUnique() {
        return { id: 'product-fixture', shopId: SHOP.id, status: 'ACTIVE', deletedAt: null, shop: { ownerId: 'seller-other', status: shop.status } };
      },
    },
    shop: { async findUnique() { return copy(shop); } },
    review: { async findFirst() { return options.existing ? { id: 'existing-review' } : null; } },
    order: { async findFirst() { return null; } },
    async $transaction(callback) { return callback(tx); },
  }, 'create-review.prisma');
  const api = loadTs('src/lib/services/reviews.ts', {
    'server-only': {},
    '../prisma': { prisma, Prisma: { Decimal, ...prismaTypes, sql: (strings, ...values) => ({ text: strings.join('?'), values }) } },
    '../http': {
      notFound: (message) => Object.assign(new Error(message), { status: 404 }),
      forbidden: (message) => Object.assign(new Error(message), { status: 403 }),
      conflict: (message) => Object.assign(new Error(message), { status: 409 }),
      unprocessable: (message) => Object.assign(new Error(message), { status: 422 }),
    },
    '../email': { notifyAccountChange: async () => {} },
  });
  return { api, creations, locks };
}

for (const [label, input, message] of [
  ['product', { targetType: 'PRODUCT', productId: 'product-fixture' }, /already reviewed this item/],
  ['shop', { targetType: 'SHOP', shopId: SHOP.id }, /already rated this shop/],
]) {
  check(`a concurrent duplicate ${label} review returns the existing conflict response`, async (t) => {
    const f = createReviewFixture(t, { uniqueViolation: true });
    await assert.rejects(f.api.createReview(USER_ID, { ...input, rating: 1, body: 'Fixture review', images: [] }), { status: 409, message });
    assert.equal(f.creations.length, 1);
  });
}

check('a review cannot be inserted after a concurrent permanent shop ban', async (t) => {
  const f = createReviewFixture(t, { transactionShopStatus: 'BANNED' });
  await assert.rejects(f.api.createReview(USER_ID, {
    targetType: 'SHOP', shopId: SHOP.id, rating: 1, body: 'Fixture review', images: [],
  }), { status: 403 });
  assert.equal(f.creations.length, 0);
  assert.equal(f.locks.length, 1);
});

function deviceIdentityFixture(t, options = {}) {
  const crypto = require('node:crypto');
  const secret = 'device-identity-fixture-secret';
  const checks = [];
  const legacyChecks = [];
  const snapshots = [];
  const locks = [];
  const recordedIdentifiers = [];
  const recordedDevices = [];
  const tx = strictMocks(t, {
    async $queryRaw() { locks.push(plain(options.userId ?? USER_ID)); return options.accountMissing ? [] : [{ status: options.accountStatus ?? 'ACTIVE' }]; },
    accountIdentifier: {
      async findMany() { return options.identifiers ?? []; },
      async createMany({ data }) { recordedIdentifiers.push(plain(data)); return { count: data.length }; },
    },
    userDevice: {
      async findMany() { return options.devices ?? []; },
      async upsert({ create, update }) { recordedDevices.push(plain({ create, update })); return { id: 'device-row' }; },
    },
    bannedIdentifier: { async createMany({ data }) { snapshots.push(plain(data)); return { count: data.length }; } },
  }, 'device-identity.transaction');
  const prisma = strictMocks(t, {
    bannedIdentifier: {
      async findFirst({ where }) { checks.push(plain(where)); return options.banned ? { id: 'banned-fixture' } : null; },
    },
    user: {
      async findFirst({ where }) { legacyChecks.push(plain(where)); return options.legacyBanned ? { id: USER_ID } : null; },
    },
    async $transaction(callback) { return callback(tx); },
  }, 'device-identity.prisma');
  const api = loadTs('src/lib/auth/device-identity.ts', {
    'server-only': {}, 'node:crypto': crypto, '../prisma': { prisma, Prisma: { sql: (strings, ...values) => ({ strings, values }) } },
    '../env': { env: () => ({ NEXTAUTH_SECRET: secret }) },
    '../http': { forbidden: (message) => Object.assign(new Error(message), { status: 403 }) },
  });
  return { api, tx, checks, legacyChecks, snapshots, locks, recordedIdentifiers, recordedDevices, secret };
}

check('registration denylist checks normalized email, phone and stable device but not a shared fingerprint', async (t) => {
  const f = deviceIdentityFixture(t, { banned: true });
  await assert.rejects(f.api.assertNoBannedIdentifier({
    email: ` ${NEW_EMAIL.toUpperCase()} `,
    phone: '+256772123456',
    device: { deviceId: 'B67E3B6A-6E19-4B70-9D51-58E28C56F101', deviceFingerprint: 'abcdef0123456789' },
  }), { status: 403 });
  assert.equal(f.checks.length, 1);
  const conditions = f.checks[0].OR;
  assert.deepEqual(conditions.map((condition) => condition.kind), ['EMAIL', 'PHONE', 'DEVICE']);
  for (const condition of conditions) assert.match(condition.valueHash, /^[a-f0-9]{64}$/);
});

check('legacy banned accounts still deny their current email and phone before denylist backfill', async (t) => {
  const f = deviceIdentityFixture(t, { legacyBanned: true });
  await assert.rejects(f.api.assertNoBannedIdentifier({ email: NEW_EMAIL }), { status: 403 });
  assert.deepEqual(f.legacyChecks[0], { status: 'BANNED', OR: [{ email: NEW_EMAIL }] });
});

check('an account ban snapshots historical and current identifiers without duplicates', async (t) => {
  const historicalEmail = require('node:crypto').createHmac('sha256', 'device-identity-fixture-secret').update(`EMAIL:${OLD_EMAIL}`).digest('hex');
  const historicalDevice = require('node:crypto').createHmac('sha256', 'device-identity-fixture-secret').update('DEVICE:old-device').digest('hex');
  const f = deviceIdentityFixture(t, {
    identifiers: [{ kind: 'EMAIL', valueHash: historicalEmail }],
    devices: [{ deviceHash: historicalDevice, fingerprintHash: 'old-fingerprint-hash' }],
  });
  await f.api.snapshotPermanentBan(f.tx, USER_ID, {
    email: OLD_EMAIL,
    phone: '+256772123456',
    device: { deviceId: 'new-device', deviceFingerprint: 'new-fingerprint' },
  }, 'Fixture permanent ban');
  assert.equal(f.snapshots.length, 1);
  const rows = f.snapshots[0];
  assert.equal(new Set(rows.map((row) => `${row.kind}:${row.valueHash}`)).size, rows.length);
  assert.equal(rows.filter((row) => row.kind === 'EMAIL').length, 1);
  assert.equal(rows.filter((row) => row.kind === 'PHONE').length, 1);
  assert.equal(rows.filter((row) => row.kind === 'DEVICE').length, 2);
  assert.ok(rows.every((row) => row.sourceUserId === USER_ID && row.reason === 'Fixture permanent ban'));
});

check('identity recording locks the account before saving identifiers and devices', async (t) => {
  const f = deviceIdentityFixture(t);
  await f.api.recordAccountIdentity(USER_ID, {
    email: OLD_EMAIL,
    phone: '+256772123456',
    device: { deviceId: 'stable-device', deviceFingerprint: 'shared-browser-signal' },
  });
  assert.deepEqual(f.locks, [USER_ID]);
  assert.equal(f.recordedIdentifiers[0].length, 2);
  assert.equal(f.recordedDevices.length, 1);
});

for (const accountStatus of ['BANNED', 'DELETED']) {
  check(`identity recording cannot commit after a concurrent ${accountStatus} account status`, async (t) => {
    const f = deviceIdentityFixture(t, { accountStatus });
    await assert.rejects(f.api.recordAccountIdentity(USER_ID, { email: OLD_EMAIL }), { status: 403 });
    assert.equal(f.recordedIdentifiers.length, 0);
    assert.equal(f.recordedDevices.length, 0);
  });
}

function guardsFixture(t, options = {}) {
  const prisma = strictMocks(t, {
    user: {
      async findUnique({ select }) {
        return project(userRow({ role: options.role ?? 'SUPER_ADMIN', status: options.status ?? 'ACTIVE' }), select);
      },
    },
    shop: { async findFirst() { return options.shop ?? null; } },
  }, 'guards.prisma');
  const api = loadTs('src/lib/auth/guards.ts', {
    'server-only': {}, 'node:crypto': require('node:crypto'),
    'next-auth': { getServerSession: async () => ({ user: { id: USER_ID } }) },
    './options': { authOptions: {}, isAccessRevoked: (status) => ['PENDING_VERIFICATION', 'SUSPENDED', 'BANNED', 'DELETED'].includes(status) },
    '../prisma': { prisma }, '../http': {
      unauthorized: (message) => Object.assign(new Error(message), { status: 401 }),
      forbidden: (message) => Object.assign(new Error(message), { status: 403 }),
    },
    '../env': { env: () => ({}) }, './device-identity': { isBannedHash: async () => false },
  });
  return api;
}

check('existing super admins can use admin tools without an active shop or seller profile', async (t) => {
  const guards = guardsFixture(t);
  assert.equal(guards.isAdminRole('ADMIN'), true);
  assert.equal(guards.isAdminRole('SUPER_ADMIN'), true);
  const admin = await guards.requireAdmin();
  assert.equal(admin.role, 'SUPER_ADMIN');
});

check('a permanently banned shop cannot enter seller tools even for its owner', async (t) => {
  const guards = guardsFixture(t, { role: 'SELLER', shop: { ...SHOP, status: 'BANNED' } });
  await assert.rejects(guards.requireSellerShop(), { status: 403 });
});

check('a pending registration session is rejected until its phone OTP is confirmed', async (t) => {
  const guards = guardsFixture(t, { status: 'PENDING_VERIFICATION' });
  assert.equal(await guards.getSessionUser(), null);
});

check('a banned account session is rejected even when its JWT still carries an id', async (t) => {
  const guards = guardsFixture(t, { status: 'BANNED' });
  assert.equal(await guards.getSessionUser(), null);
});

for (const [label, decision, beforeDocument, settled] of [
  ['full approval', 'APPROVE', 'SUBMITTED', { kycStatus: 'APPROVED', status: 'ACTIVE' }],
  ['partial approval', 'APPROVE', 'SUBMITTED', { kycStatus: 'UNDER_REVIEW', status: 'PENDING' }],
  ['rejection', 'REJECT', 'SUBMITTED', { kycStatus: 'REJECTED', status: 'PENDING' }],
  ['unchanged decision', 'APPROVE', 'APPROVED', { kycStatus: 'UNDER_REVIEW', status: 'PENDING' }],
]) {
  check(`KYC ${label} email reflects the settled state after commit`, async (t) => {
    const events = [];
    const f = serviceFixture(t, {
      shop: {
        async findUnique() { return { ...SHOP, status: 'PENDING', kycStatus: 'UNDER_REVIEW' }; },
        async findUniqueOrThrow() { return copy(settled); },
      },
      kycDocument: { async findMany() { return [{ id: 'doc-fixture', status: beforeDocument }]; } },
      async $transaction(callback) {
        const result = await callback(strictMocks(t, {
          kycDocument: {
            async updateMany() { return { count: 1 }; },
            async findMany() {
              return [{ status: decision === 'APPROVE' ? 'APPROVED' : 'REJECTED' },
                ...(settled.kycStatus === 'UNDER_REVIEW' ? [{ status: 'SUBMITTED' }] : [])];
            },
          },
          shop: { async update() { return copy(settled); } },
          auditLog: { async create() { return {}; } },
          notification: { async create() { return {}; } },
        }, 'kyc.transaction'));
        events.push('transaction.committed');
        return result;
      },
    }, { events });
    const result = await f.loadShops().decideKyc({ shopId: SHOP.id, documentIds: ['doc-fixture'], decision, reviewerId: 'admin-fixture', note: 'private-fixture-review-text' });
    assert.equal(result.kycStatus, settled.kycStatus);
    if (label === 'unchanged decision') {
      assert.equal(f.email.mails.length, 0);
    } else {
      assert.match(f.email.mails[0].text, new RegExp(settled.kycStatus.toLowerCase().replace(/_/g, ' ')));
      if (label === 'partial approval') assert.doesNotMatch(f.email.mails[0].text, /approved/);
      noSensitiveText(f.email.mails, ['private-fixture-review-text', 'doc-fixture']);
      ordered(events, 'transaction.committed', 'notify.start', 'notify.finish');
    }
  });
}

check('KYC approval cannot reactivate a concurrently banned shop', async (t) => {
  const f = serviceFixture(t, {
    shop: { async findUnique() { return { ...SHOP, status: 'PENDING', kycStatus: 'UNDER_REVIEW' }; } },
    kycDocument: { async findMany() { return [{ id: 'doc-fixture', status: 'SUBMITTED' }]; } },
    async $transaction(callback) {
      return callback(strictMocks(t, {
        kycDocument: {
          async updateMany() { return { count: 1 }; },
          async findMany() { return [{ status: 'APPROVED' }]; },
        },
        shop: {
          async update({ where }) {
            assert.equal(where.status.not, 'BANNED');
            throw new FixturePrismaError('P2025');
          },
        },
        auditLog: { async create() { return {}; } },
        notification: { async create() { return {}; } },
      }, 'kyc-race.transaction'));
    },
  });
  await assert.rejects(f.loadShops().decideKyc({
    shopId: SHOP.id, documentIds: ['doc-fixture'], decision: 'APPROVE', reviewerId: 'admin-fixture',
  }), { status: 409 });
  assert.equal(f.email.mails.length, 0);
});

function closureRequestRow(overrides = {}) {
  return {
    id: 'closure-request-1',
    userId: USER_ID,
    reason: 'I no longer need the account.',
    status: 'PENDING',
    requestedAt: new Date('2026-11-29T09:00:00Z'),
    reviewedAt: null,
    reviewedById: null,
    reviewReason: null,
    ...overrides,
  };
}

function closureServiceFixture(t, options = {}) {
  let user = userRow({ status: options.userStatus ?? 'ACTIVE' });
  let request = options.request === null ? null : closureRequestRow(options.request);
  const events = options.events ?? [];
  const userWrites = [];
  const requestWrites = [];
  const revokedChallenges = [];
  const audits = [];
  const notifications = [];
  const database = {
    user: {
      async findUnique(query) { return project(user, query.select); },
      async update({ where, data, select }) {
        userWrites.push(plain({ where, data }));
        if (options.concurrentBanned || where.status?.notIn?.includes(user.status)) throw new FixturePrismaError('P2025');
        assignDefined(user, data);
        return project(user, select);
      },
    },
    accountClosureRequest: {
      async findUnique(query) {
        if (!request || (query.where.userId && query.where.userId !== request.userId)) return null;
        if (query.include?.user) return { ...copy(request), user: project(user, query.include.user.select) };
        return project(request, query.select);
      },
      async upsert({ where, create, update, select }) {
        assert.equal(where.userId, USER_ID);
        requestWrites.push(plain(update));
        request = request ? assignDefined(request, update) : { id: 'closure-request-1', ...copy(create) };
        return project(request, select);
      },
      async update({ where, data, select }) {
        requestWrites.push(plain({ where, data }));
        if (where.status === 'PENDING' && request.status !== 'PENDING') throw new FixturePrismaError('P2025');
        assignDefined(request, data);
        return project(request, select);
      },
    },
    order: { async count() { return options.openOrders ?? 0; } },
    shop: { async findFirst() { return options.shop ?? null; } },
    payout: { async count() { return options.payouts ?? 0; } },
    twoFactorChallenge: {
      async updateMany(query) { revokedChallenges.push(plain(query)); return { count: 1 }; },
    },
    notification: {
      async create({ data }) { notifications.push(plain(data)); return copy(data); },
    },
    accountClosureDecision: {
      async create({ data }) { audits.push(plain(data)); return copy(data); },
    },
    async $transaction(callback) {
      const beforeUser = copy(user);
      const beforeRequest = copy(request);
      try {
        const result = await callback(strictMocks(t, database, 'closure.transaction'));
        events.push('transaction.committed');
        return result;
      } catch (error) {
        user = beforeUser;
        request = beforeRequest;
        throw error;
      }
    },
  };
  const harness = serviceFixture(t, database, { events });
  return {
    ...harness,
    userWrites,
    requestWrites,
    revokedChallenges,
    audits,
    notifications,
    get user() { return copy(user); },
    get request() { return copy(request); },
  };
}

check('account route no longer exposes immediate deletion', (t) => {
  const route = loadTs('src/app/api/me/route.ts', {
    '@/lib/http': { withRoute: (handler) => handler, jsonBody: (body) => ({ body }), readJson: async () => ({}), privateCache: () => ({}) },
    '@/lib/auth/guards': { requireUser: async () => userRow() },
    '@/lib/services/accounts': { loadMe: async () => ({}), updateProfile: async () => ({}) },
    '@/lib/validation/auth': { updateProfileSchema: {} },
  });
  assert.equal(route.DELETE, undefined);
});

check('closure request endpoint creates a pending request instead of closing the account', async (t) => {
  const calls = [];
  const pending = closureRequestRow({ reason: 'Please close my account.' });
  const route = loadTs('src/app/api/me/closure/route.ts', {
    '@/lib/http': {
      withRoute: (handler) => handler,
      created: (body) => ({ body, status: 201 }),
      readJson: async () => ({ reason: 'Please close my account.' }),
      privateCache: () => ({}),
    },
    '@/lib/auth/guards': { requireUser: async () => ({ id: USER_ID }) },
    '@/lib/services/account-closure': {
      async requestAccountClosure(...args) { calls.push(copy(args)); return pending; },
    },
    '@/lib/validation/auth': { accountClosureRequestSchema: {} },
  });
  const result = await route.POST(new Request('http://fixture.test/api/me/closure', { method: 'POST' }));
  assert.deepEqual(calls, [[USER_ID, 'Please close my account.']]);
  assert.deepEqual(plain(result), { body: plain(pending), status: 201 });
});

check('admin closure endpoint requires an admin and records the deciding admin id', async (t) => {
  const calls = [];
  const route = loadTs('src/app/api/admin/closures/[requestId]/route.ts', {
    zod,
    '@/lib/http': {
      withRoute: (handler) => handler,
      readJson: async () => ({ decision: 'APPROVE', reason: 'Request verified with the account owner.' }),
      jsonBody: (body) => ({ body }),
      privateCache: () => ({}),
    },
    '@/lib/auth/guards': { requireAdmin: async () => ({ id: 'admin-fixture' }) },
    '@/lib/services/account-closure': {
      async reviewAccountClosure(...args) { calls.push(copy(args)); return { status: 'APPROVED' }; },
    },
    '@/lib/validation/commerce': { adminAccountClosureDecisionSchema: {} },
  });
  const result = await route.PATCH(new Request('http://fixture.test/api/admin/closures/closure-1', { method: 'PATCH' }), {
    params: { requestId: 'closure-request-1' },
  });
  assert.deepEqual(calls, [['closure-request-1', { decision: 'APPROVE', reason: 'Request verified with the account owner.', actorId: 'admin-fixture' }]]);
  assert.deepEqual(plain(result), { body: { status: 'APPROVED' } });
});

check('account closure request stays pending and does not sign the user out or send a closure email', async (t) => {
  const f = closureServiceFixture(t, { request: null });
  const result = await f.loadClosure().requestAccountClosure(USER_ID, 'Ready to leave.');
  assert.equal(result.status, 'PENDING');
  assert.equal(f.user.status, 'ACTIVE');
  assert.equal(f.user.email, OLD_EMAIL);
  assert.equal(f.userWrites.length, 0);
  assert.equal(f.email.mails.length, 0);
});

check('a second pending closure request is refused without creating another request', async (t) => {
  const f = closureServiceFixture(t);
  await assert.rejects(f.loadClosure().requestAccountClosure(USER_ID), { status: 409 });
  assert.equal(f.requestWrites.length, 0);
});

check('open orders block a closure request before it reaches an admin', async (t) => {
  const f = closureServiceFixture(t, { request: null, openOrders: 1 });
  await assert.rejects(f.loadClosure().requestAccountClosure(USER_ID), { status: 422 });
  assert.equal(f.requestWrites.length, 0);
});

check('closure approval scrubs the account, revokes challenges, audits the decision, and emails the captured address', async (t) => {
  const f = closureServiceFixture(t);
  const result = await f.loadClosure().reviewAccountClosure('closure-request-1', {
    decision: 'APPROVE',
    reason: 'Identity and closure request verified.',
    actorId: 'admin-fixture',
  });
  assert.deepEqual(plain(result), { status: 'APPROVED' });
  assert.equal(f.user.status, 'DELETED');
  assert.equal(f.user.email, null);
  assert.equal(f.user.name, null);
  assert.equal(f.user.phone, `deleted:${USER_ID}`);
  assert.equal(f.user.passwordHash, null);
  assert.equal(f.request.status, 'APPROVED');
  assert.equal(f.revokedChallenges.length, 1);
  assert.equal(f.audits.length, 1);
  assert.equal(f.audits[0].decision, 'APPROVE');
  assert.equal(f.audits[0].reviewedById, 'admin-fixture');
  assert.equal(f.email.mails.length, 1);
  assert.equal(f.email.mails[0].to, OLD_EMAIL);
  assert.match(f.email.mails[0].subject, /closure request was approved/);
  assert.match(f.email.mails[0].text, /request to close/);
  ordered(f.events, 'transaction.committed', 'notify.start', 'notify.finish');
});

check('closure approval cannot overwrite a concurrent permanent ban or send a confirmation', async (t) => {
  const f = closureServiceFixture(t, { concurrentBanned: true });
  await assert.rejects(f.loadClosure().reviewAccountClosure('closure-request-1', {
    decision: 'APPROVE',
    reason: 'Request verified with the account owner.',
    actorId: 'admin-fixture',
  }), { status: 409 });
  assert.equal(f.user.status, 'ACTIVE');
  assert.equal(f.request.status, 'PENDING');
  assert.equal(f.email.mails.length, 0);
});

check('closure rejection leaves the account active and emails the admin reason', async (t) => {
  const f = closureServiceFixture(t);
  const result = await f.loadClosure().reviewAccountClosure('closure-request-1', {
    decision: 'REJECT',
    reason: 'Please settle the open order first.',
    actorId: 'admin-fixture',
  });
  assert.deepEqual(plain(result), { status: 'REJECTED' });
  assert.equal(f.user.status, 'ACTIVE');
  assert.equal(f.user.email, OLD_EMAIL);
  assert.equal(f.request.status, 'REJECTED');
  assert.equal(f.notifications.length, 1);
  assert.equal(f.audits[0].decision, 'REJECT');
  assert.equal(f.email.mails.length, 1);
  assert.match(f.email.mails[0].subject, /not approved/);
  assert.match(f.email.mails[0].text, /settle the open order/);
});

check('an admin cannot approve their own closure request', async (t) => {
  const f = closureServiceFixture(t);
  await assert.rejects(f.loadClosure().reviewAccountClosure('closure-request-1', {
    decision: 'APPROVE',
    reason: 'I am leaving the platform.',
    actorId: USER_ID,
  }), { status: 403 });
  assert.equal(f.user.status, 'ACTIVE');
  assert.equal(f.request.status, 'PENDING');
  assert.equal(f.email.mails.length, 0);
});

function testingGoodsSelection() {
  return loadTs('prisma/seed-testing-goods.ts', {
    'node:crypto': require('node:crypto'),
    '@prisma/client': {
      PrismaClient: class PrismaClient { async $disconnect() {} },
      ProductStatus: { DRAFT: 'DRAFT' },
      StockMovementReason: { PURCHASE_IN: 'PURCHASE_IN' },
    },
  }, { process: Object.freeze({ env: Object.freeze({}), argv: Object.freeze(['node', 'test-runner']) }) });
}

check('testing-goods selection is stable by shop id and preserves existing products', () => {
  const { selectTestingGoods } = testingGoodsSelection();
  const first = selectTestingGoods('shop-stable-id', []);
  const second = selectTestingGoods('shop-stable-id', []);
  assert.deepEqual(first.map((good) => good.slug), second.map((good) => good.slug));
  assert.equal(first.length, 3);
  assert.equal(new Set(first.map((good) => good.slug)).size, 3);

  const existingSlugs = first.map((good) => `testing-${good.slug}`).reverse();
  const preserved = selectTestingGoods('a-different-shop-id', existingSlugs);
  assert.deepEqual(new Set(preserved.map((good) => `testing-${good.slug}`)), new Set(existingSlugs));

  const partial = selectTestingGoods('shop-stable-id', [existingSlugs[0]]);
  assert.equal(partial.length, 3);
  assert.ok(partial.some((good) => `testing-${good.slug}` === existingSlugs[0]));
  assert.equal(new Set(partial.map((good) => good.slug)).size, 3);
});

check('the migration adds active-review uniqueness and blocks mandatory 2FA without email', () => {
  const sql = readFileSync(path.resolve(__dirname, 'prisma/migrations/20261126000000_permanent_bans_and_2fa/migration.sql'), 'utf8');
  assert.match(sql, /CREATE UNIQUE INDEX "reviews_active_product_per_user_idx"/);
  assert.match(sql, /CREATE UNIQUE INDEX "reviews_active_shop_per_user_idx"/);
  assert.match(sql, /Mandatory email 2FA requires an email address/);
  assert.match(sql, /"provider" TEXT NOT NULL DEFAULT 'password'/);
});

check('the closure migration creates one reviewable request per account and durable decisions', () => {
  const sql = readFileSync(path.resolve(__dirname, 'prisma/migrations/20261129000000_admin_approved_account_closure/migration.sql'), 'utf8');
  assert.match(sql, /CREATE TYPE "AccountClosureStatus" AS ENUM \('PENDING', 'APPROVED', 'REJECTED'\)/);
  assert.match(sql, /CREATE TABLE "account_closure_requests"/);
  assert.match(sql, /CREATE UNIQUE INDEX "account_closure_requests_userId_key"/);
  assert.match(sql, /CREATE TYPE "AccountClosureDecisionValue" AS ENUM \('APPROVE', 'REJECT'\)/);
  assert.match(sql, /CREATE TABLE "account_closure_decisions"/);
  assert.match(sql, /"reason" TEXT NOT NULL/);
});

const commerceHttp = Object.fromEntries([
  ['badRequest', 400], ['conflict', 409], ['forbidden', 403], ['notFound', 404], ['unprocessable', 422],
].map(([name, status]) => [name, (message) => Object.assign(new Error(message), { status })]));
const prismaSqlMock = { sql: (strings, ...values) => ({ strings, values }), join: (values) => values };

function orderDetailRow(status = 'BANNED') {
  return {
    id: 'order-fixture', orderNumber: 'BZ-ORDER-1', groupId: 'group-fixture', status: 'AWAITING_CONFIRMATION', currency: 'UGX',
    subtotalMinor: 10000n, discountMinor: 0n, shippingFeeMinor: 1000n, taxMinor: 1000n, platformFeeMinor: 1000n,
    totalMinor: 11000n, amountPaidMinor: 0n, refundedMinor: 0n, shopId: SHOP.id, placedAt: new Date(), expiresAt: null,
    trackingNumber: null, courierName: null, shipmentStatus: 'PENDING', districtId: 101, recipientName: 'Buyer',
    recipientPhone: '+256772123456', buyerId: 'buyer-fixture', buyer: { id: 'buyer-fixture', name: 'Buyer', phone: '+256772123456' },
    shop: { id: SHOP.id, name: SHOP.name, slug: SHOP.slug, ownerId: USER_ID, status },
    items: [], payments: [], refunds: [], statusHistory: [], reviews: [], district: { name: 'Kampala' },
    shippingAddressSnapshot: {}, deliveryNote: null, buyerNote: null, sellerNote: null, cancellationReason: null, estimatedDeliveryAt: null,
  };
}

function ordersFixture(t, options = {}) {
  const shopReads = [];
  const locks = [];
  const order = options.order ?? orderDetailRow(options.shopStatus ?? 'BANNED');
  const tx = strictMocks(t, {
    async $queryRaw() { locks.push(true); return [{ status: options.concurrentShopStatus ?? 'BANNED' }]; },
  }, 'orders.transaction');
  const prisma = strictMocks(t, {
    shop: { async findMany({ where }) { shopReads.push(plain(where)); return []; } },
    order: { async findUnique() { return copy(order); } },
    async $transaction(callback) { return callback(tx); },
  }, 'orders.prisma');
  const api = loadTs('src/lib/services/orders.ts', {
    'server-only': {}, '../prisma': { prisma, Prisma: prismaSqlMock }, '../http': commerceHttp,
    '../money': { formatMoney: (value) => String(value) },
    '../sms': { sendSms: async () => {}, orderDispatchedMessage: () => 'dispatched' },
    '../otp': { assertOrderConfirmOtp: async () => {}, requestOtp: async () => {} },
    '../phone': { maskPhone: (phone) => phone }, '../payments': { settlePaymentSuccess: async () => {} },
    './orders-shared': { STALE_RESERVATION_MS: 1000 },
    '../auth/guards': { isAdminRole: (role) => role === 'ADMIN' || role === 'SUPER_ADMIN' },
  });
  return { api, shopReads, locks, order: copy(order) };
}

const sellerUser = { id: USER_ID, role: 'SELLER', name: 'Seller', phone: null, email: OLD_EMAIL, preferredCurrency: 'UGX' };

check('seller order listing excludes permanently banned shops', async (t) => {
  const f = ordersFixture(t);
  const result = await f.api.listOrders(sellerUser, { page: 1, perPage: 20 });
  assert.deepEqual(f.shopReads[0], { ownerId: USER_ID, status: { not: 'BANNED' } });
  assert.deepEqual(plain(result.orders), []);
});

check('a banned shop owner cannot read buyer order details while the buyer and admins still can', async (t) => {
  const f = ordersFixture(t);
  await assert.rejects(f.api.getOrderDetail(f.order.id, sellerUser), { status: 403 });
  const buyer = { ...sellerUser, id: 'buyer-fixture', role: 'BUYER' };
  assert.equal((await f.api.getOrderDetail(f.order.id, buyer)).buyerId, 'buyer-fixture');
  const admin = { ...sellerUser, role: 'SUPER_ADMIN' };
  assert.equal((await f.api.getOrderDetail(f.order.id, admin)).shopId, SHOP.id);
});

for (const action of ['transition', 'cancel']) {
  check(`a concurrent shop ban blocks seller order ${action} inside the transaction`, async (t) => {
    const f = ordersFixture(t, { shopStatus: 'ACTIVE', concurrentShopStatus: 'BANNED' });
    const operation = action === 'transition'
      ? f.api.sellerTransition({ orderId: f.order.id, user: sellerUser, to: 'CONFIRMED', consumedStock: false })
      : f.api.cancelOrder({ orderId: f.order.id, user: sellerUser, reason: 'Seller cancelled', restock: false });
    await assert.rejects(operation, { status: 403 });
    assert.equal(f.locks.length, 1);
  });
}

check('public product detail excludes a permanently banned shop', async (t) => {
  const reads = [];
  const prisma = strictMocks(t, {
    product: { async findFirst({ where }) { reads.push(plain(where)); return null; } },
  }, 'products.prisma');
  const api = loadTs('src/lib/services/products.ts', {
    'server-only': {}, '../prisma': { prisma, Prisma: {} }, '../http': commerceHttp,
    '../slug': { productSlugTaken: async () => false, uniqueSlug: async () => 'slug' },
    '../cloudinary': { thumbUrl: (url) => url, destroyAsset: async () => {} },
    '../auth/guards': { assertMayListInCategory: async () => {} },
  });
  await assert.rejects(api.getProductForShop(SHOP.slug, 'testing-good'), { status: 404 });
  assert.deepEqual(reads[0].shop.is, { slug: SHOP.slug, deletedAt: null, status: { not: 'BANNED' } });
});

function checkoutBanRaceFixture(t) {
  const locks = [];
  const cart = { id: 'cart-fixture', userId: USER_ID, status: 'ACTIVE', items: [{ variantId: 'variant-fixture', quantity: 1 }] };
  const quote = {
    currency: 'UGX', districtId: 101, districtName: 'Kampala', zone: { id: 1, code: 'KLA', name: 'Kampala' },
    baskets: [{ shopId: SHOP.id, shopName: SHOP.name, currency: 'UGX', lines: [], cashOnDeliveryAllowed: true }],
    totalMinor: 11000, discountMinor: 0, couponCode: null,
  };
  const tx = strictMocks(t, {
    async $queryRaw() { locks.push(true); return [{ id: SHOP.id, status: 'BANNED', vacationMode: false, deletedAt: null }]; },
  }, 'checkout.transaction');
  const prisma = strictMocks(t, {
    cart: { async findUnique() { return copy(cart); } },
    payment: { async findUnique() { return null; } },
    user: { async findUniqueOrThrow() { return { id: USER_ID, name: 'Buyer', phone: '+256772123456' }; } },
    async $transaction(callback) { return callback(tx); },
  }, 'checkout.prisma');
  const api = loadTs('src/lib/services/checkout.ts', {
    'server-only': {}, '../prisma': { prisma, Prisma: prismaSqlMock }, '../http': commerceHttp,
    './pricing': { quoteBasket: async () => quote },
    '../ids': {
      newOrderGroupReference: () => 'group-ref', newOrderNumber: () => 'order-number', newTrackingNumber: () => 'tracking',
      paymentExternalIdForKey: (key) => key, withUniqueRetry: (callback) => callback(),
    },
    '../phone': { currencyForRegion: () => 'UGX', tryNormalisePhone: () => ({ ok: true, phone: { region: 'UG' } }) },
    '../env': { env: () => ({ COD_ENABLED: true, NODE_ENV: 'production' }) },
    '../sms': { sendSms: async () => {} }, '../payments': { initiatePayment: async () => {} },
    './orders-shared': { COD_TTL_MS: 1000, PAYMENT_TTL_MS: 1000, buildOrderSnapshot: () => ({}) },
  });
  return { api, locks };
}

check('checkout locks and rechecks shop status before reserving stock or creating an order', async (t) => {
  const f = checkoutBanRaceFixture(t);
  await assert.rejects(f.api.checkout({
    userId: USER_ID, cartId: 'cart-fixture', address: {}, deliveryDistrictId: 101,
    fulfilmentType: 'SELLER_DELIVERY', paymentProvider: 'CASH_ON_DELIVERY', idempotencyKey: 'fixture-idempotency-key',
  }), { status: 409 });
  assert.equal(f.locks.length, 1);
});

function paymentsFixture(t, options = {}) {
  const events = [];
  const transactions = [];
  const providerCalls = [];
  const created = [];
  const payment = {
    id: 'payment-fixture', orderId: 'order-fixture', purpose: 'ORDER', provider: 'MTN_MOMO', status: options.status ?? 'INITIATED',
    amountMinor: 11000n, currency: 'UGX', payerPhone: '+256772123456', payerName: 'Buyer', externalId: 'external-fixture',
    providerReference: null, clientCheckoutId: null, requestedAt: new Date(), expiresAt: null, failureCode: null,
    failureReason: null, retryCount: options.retryCount ?? 0, completedAt: null, createdAt: new Date(),
    rawRequest: null, rawResponse: null,
    order: {
      id: 'order-fixture', groupId: 'group-fixture', orderNumber: 'BZ-ORDER-1', currency: 'UGX',
      buyer: { email: 'buyer@example.test' },
    },
  };
  const rows = new Map([[payment.id, copy(payment)]]);
  const shop = {
    status: options.shopStatus ?? 'ACTIVE', ownerStatus: options.ownerStatus ?? 'ACTIVE',
    deletedAt: options.deletedAt ?? null,
  };
  const adapter = {
    async initiate(request) {
      events.push('provider.start');
      providerCalls.push(copy(request));
      if (options.providerError) throw options.providerError;
      return options.providerResult ?? {
        status: 'PROCESSING', providerReference: 'provider-ref', clientToken: null, redirectUrl: null,
        buyerInstruction: 'Approve the prompt', expiresAt: new Date(), failureReason: null, raw: { fixture: true },
      };
    },
  };
  const tx = strictMocks(t, {
    async $queryRaw(query) {
      events.push('shop.locked');
      assert.match(query.strings.join('?'), /FOR UPDATE OF s/);
      return options.missingOrder ? [] : [copy(shop)];
    },
    payment: {
      async update({ where, data }) {
        events.push('payment.updated');
        const row = rows.get(where.id);
        assert.ok(row, `Missing fixture payment ${where.id}`);
        assignDefined(row, data);
        return copy(row);
      },
    },
  }, 'payments.transaction');
  const prisma = strictMocks(t, {
    payment: {
      async findUnique({ where, select }) {
        const row = rows.get(where.id);
        return row ? project(row, select) : null;
      },
      async create({ data }) {
        events.push('payment.created');
        const row = {
          ...copy(payment), ...copy(data), id: `payment-retry-${created.length + 1}`,
          status: 'INITIATED', retryCount: 0, providerReference: null, clientCheckoutId: null,
          requestedAt: new Date(), expiresAt: new Date(), failureCode: null, failureReason: null,
          completedAt: null, createdAt: new Date(), rawRequest: null, rawResponse: null,
        };
        rows.set(row.id, row);
        created.push(row);
        return copy(row);
      },
      async update({ where, data }) {
        events.push('payment.updated');
        const row = rows.get(where.id);
        assert.ok(row, `Missing fixture payment ${where.id}`);
        assignDefined(row, data);
        return copy(row);
      },
    },
    async $transaction(callback, transactionOptions) {
      transactions.push(copy(transactionOptions));
      const snapshot = structuredClone([...rows]);
      try {
        const result = await callback(tx);
        events.push('transaction.committed');
        return result;
      } catch (error) {
        rows.clear();
        for (const [id, row] of snapshot) rows.set(id, row);
        events.push('transaction.rolled-back');
        throw error;
      }
    },
  }, 'payments.prisma');
  const api = loadTs('src/lib/payments/index.ts', {
    'server-only': {}, '../prisma': { prisma, Prisma: prismaSqlMock }, '../http': commerceHttp,
    '../auth/guards': { isAdminRole: (role) => role === 'ADMIN' || role === 'SUPER_ADMIN' },
    '../phone': { maskPhone: (phone) => phone }, '../env': { env: () => ({ NEXT_PUBLIC_APP_URL: 'https://fixture.test', MTN_MOMO_CALLBACK_BASE_URL: 'https://fixture.test' }) },
    '../ids': { newPaymentExternalId: () => `external-retry-${created.length + 1}` },
    './airtel-money': { airtelKenya: adapter, airtelUganda: adapter },
    './cash-on-delivery': { cashOnDelivery: adapter }, './mtn-momo': { mtnMomo: adapter }, './stripe-card': { stripeCard: adapter },
  });
  return { api, events, transactions, providerCalls, created, rows };
}

for (const scenario of [
  { label: 'banned shop', shopStatus: 'BANNED' },
  { label: 'banned owner', ownerStatus: 'BANNED' },
  { label: 'deleted owner', ownerStatus: 'DELETED' },
  { label: 'deleted shop', deletedAt: new Date('2026-11-27T00:00:00Z') },
]) {
  check(`a ${scenario.label} cannot initiate a payment`, async (t) => {
    const f = paymentsFixture(t, scenario);
    await assert.rejects(f.api.initiatePayment('payment-fixture'), { status: 409 });
    assert.equal(f.providerCalls.length, 0);
    assert.equal(f.events.includes('payment.updated'), false);
    ordered(f.events, 'shop.locked', 'transaction.rolled-back');
  });
}

check('payment initiation holds the shop lock before calling the provider and persists its response', async (t) => {
  const f = paymentsFixture(t);
  const result = await f.api.initiatePayment('payment-fixture');
  assert.equal(result.payment.status, 'PROCESSING');
  assert.equal(result.payment.providerReference, 'provider-ref');
  assert.equal(result.instruction, 'Approve the prompt');
  assert.equal(f.providerCalls.length, 1);
  ordered(f.events, 'shop.locked', 'provider.start', 'payment.updated', 'transaction.committed');
  assert.deepEqual(f.transactions, [{ maxWait: 10000, timeout: 45000 }]);
});

check('an unknown provider outcome remains processing and commits inside the shop lock', async (t) => {
  const f = paymentsFixture(t, { providerError: new Error('Fixture provider timeout') });
  const result = await f.api.initiatePayment('payment-fixture');
  assert.equal(result.payment.status, 'PROCESSING');
  assert.match(result.payment.rawResponse.initiateError, /Fixture provider timeout/);
  ordered(f.events, 'shop.locked', 'provider.start', 'payment.updated', 'transaction.committed');
});

check('payment initiation rejects a missing order before calling the provider', async (t) => {
  const f = paymentsFixture(t, { missingOrder: true });
  await assert.rejects(f.api.initiatePayment('payment-fixture'), { status: 404 });
  assert.equal(f.providerCalls.length, 0);
});

check('a banned shop cannot create a replacement payment during retry', async (t) => {
  const f = paymentsFixture(t, { status: 'FAILED', shopStatus: 'BANNED' });
  await assert.rejects(f.api.retryPayment('payment-fixture', {}), { status: 409 });
  assert.equal(f.created.length, 0);
  assert.equal(f.providerCalls.length, 0);
  assert.equal(f.rows.get('payment-fixture').retryCount, 0);
  assert.deepEqual(f.transactions, [{ maxWait: 10000, timeout: 5000 }]);
});

check('an active shop retry creates and initiates one replacement payment', async (t) => {
  const f = paymentsFixture(t, { status: 'FAILED' });
  const result = await f.api.retryPayment('payment-fixture', { payerPhone: '+256772999999' });
  assert.equal(result.payment.status, 'PROCESSING');
  assert.equal(f.created.length, 1);
  assert.equal(f.providerCalls.length, 1);
  assert.equal(f.providerCalls[0].externalId, 'external-retry-1');
  assert.equal(f.providerCalls[0].payerPhone, '+256772999999');
  assert.equal(f.rows.get('payment-fixture').retryCount, 1);
  assert.equal(f.rows.get('payment-fixture').status, 'CANCELLED');
  ordered(f.events, 'shop.locked', 'transaction.committed', 'payment.created', 'payment.updated', 'shop.locked', 'provider.start');
  assert.deepEqual(f.transactions, [
    { maxWait: 10000, timeout: 5000 },
    { maxWait: 10000, timeout: 45000 },
  ]);
});
