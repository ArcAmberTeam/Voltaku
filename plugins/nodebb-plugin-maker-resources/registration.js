'use strict';

const { createHmac, randomBytes, randomInt, timingSafeEqual } = require('node:crypto');
const core = path => nodebb.require(path);
const meta = core('./src/meta');
const emailer = core('./src/emailer');
const user = core('./src/user');
const utils = core('./src/utils');
const nconf = core('nconf');
const winston = core('winston');
const { limiter } = require('./security');

const expiryMinutes = 10;
const expiryMs = expiryMinutes * 60_000;
const resendMs = 60_000;
const capacity = 10_000;
const unavailable = '注册邮件服务暂不可用，请联系管理员。';
const invalidCode = '验证码错误、已使用或已过期，请检查后重试。';
const challenges = new Map();
const recipients = new Map();
const verifiedRegistration = Symbol('verifiedRegistration');
const codeKey = randomBytes(32);
let nextSweep = 0;

function mailConfigured() {
 const { config } = meta;
 return Number(config['email:smtpTransport:enabled']) === 1 &&
  utils.isEmailValid(config['email:from'] || '');
}

function emailAddress(value) {
 return typeof value === 'string' ? value.trim().toLowerCase() : '';
}

function validEmail(email) {
 return email.length <= 254 && utils.isEmailValid(email);
}

function digest(sessionId, email, code) {
 return createHmac('sha256', codeKey).update(JSON.stringify([sessionId, email, code])).digest();
}

function prune(now) {
 if (now < nextSweep) return;
 for (const map of [challenges, recipients]) {
  for (const [key, record] of map) {
   if (record.expires <= now) map.delete(key);
  }
 }
 nextSweep = now + resendMs;
}

exports.init = ({ router, middleware }) => {
 router.post('/api/maker/registration/email-code', middleware.applyCSRF, middleware.applyBlacklist,
  limiter({ limit: 10, windowMs: expiryMs }), sendCode);
};

async function sendCode(req, res) {
 res.set('Cache-Control', 'no-store');
 const registrationType = meta.config.registrationType || 'normal';
 if (req.uid > 0 || registrationType === 'disabled') {
  return res.status(403).json({ error: '当前无法注册。' });
 }
 if (!mailConfigured()) return res.status(503).json({ error: unavailable });

 const email = emailAddress(req.body?.email);
 if (!validEmail(email)) return res.status(400).json({ error: '请输入有效的邮箱地址。' });
 const token = typeof req.body?.token === 'string' ? req.body.token : '';
 if (token || ['invite-only', 'admin-invite-only'].includes(registrationType)) {
  try {
   await user.verifyInvitation({ token });
  } catch {
   return res.status(403).json({ error: '请使用有效邀请注册。' });
  }
 }

 const now = Date.now();
 prune(now);
 const previous = challenges.get(req.sessionID);
 const recipient = recipients.get(email);
 if (previous?.sending || previous?.resendAt > now || recipient?.resendAt > now ||
     (recipient?.expires > now && recipient.count >= 3)) {
  return res.status(429).json({ error: '验证码发送过于频繁，请稍后重试。' });
 }
 if ((!previous && challenges.size >= capacity) || (!recipient && recipients.size >= capacity)) {
  return res.status(503).json({ error: '注册请求较多，请稍后重试。' });
 }

 const expires = now + expiryMs;
 const resendAt = now + resendMs;
 const code = String(randomInt(0, 100_000_000)).padStart(8, '0');
 const challenge = {
  email, expires, resendAt, attempts: 0, sending: true,
  digest: digest(req.sessionID, email, code),
 };
 challenges.set(req.sessionID, challenge);
 recipients.set(email, { expires, resendAt, count: recipient?.expires > now ? recipient.count + 1 : 1 });
 try {
  await emailer.sendToEmail('maker-register-code', email, 'zh-CN', {
   subject: '注册邮箱验证码', code, expiryMinutes,
  });
 } catch (err) {
  winston.warn('[maker/registration] Failed to send signup verification email (%s)', err.code || 'SMTP');
  challenge.digest = null;
  return res.status(503).json({ error: '验证码发送失败，请稍后重试。' });
 } finally {
  challenge.sending = false;
 }
 res.json({ message: `验证码已发送，${expiryMinutes} 分钟内有效。请查收邮件。` });
}

exports.build = async (data) => {
 const available = mailConfigured();
 const relativePath = nconf.get('relative_path') || '';
 data.templateData.regFormEntry.push({
  inputId: 'maker-registration-email',
  label: '电子邮箱',
  html: `<input class="form-control" type="email" id="maker-registration-email" name="email" autocomplete="email" required maxlength="254" aria-describedby="maker-email-status">
   <div class="d-flex align-items-center gap-2 mt-2">
    <button class="btn btn-outline-secondary" type="button" data-maker-email-code="${relativePath}/api/maker/registration/email-code"${available ? '' : ' disabled'}>发送验证码</button>
   </div>
   <p id="maker-email-status" class="form-text mb-0" role="status">${available ? '注册需要验证邮箱。两次发送至少间隔 60 秒。' : unavailable}</p>`,
 }, {
  inputId: 'maker-registration-code',
  label: '邮箱验证码',
  html: '<input class="form-control" id="maker-registration-code" name="makerEmailCode" inputmode="numeric" autocomplete="one-time-code" required maxlength="8" pattern="[0-9]{8}" placeholder="输入邮件中的 8 位验证码">',
 });
 return data;
};

exports.check = async (data) => {
 const { req, userData } = data;
 const code = userData.makerEmailCode;
 delete userData.makerEmailCode;
 delete userData.updateEmail;
 if (!mailConfigured()) throw new Error(unavailable);

 const email = emailAddress(userData.email);
 if (!validEmail(email)) throw new Error('请输入有效的邮箱地址。');
 const challenge = challenges.get(req.sessionID);
 if (!challenge?.digest || challenge.sending || challenge.email !== email || challenge.expires <= Date.now()) {
  throw new Error(invalidCode);
 }
 if (typeof code !== 'string' || !/^\d{8}$/.test(code) ||
     !timingSafeEqual(challenge.digest, digest(req.sessionID, email, code))) {
  challenge.attempts += 1;
  if (challenge.attempts >= 5) challenge.digest = null;
  throw new Error(invalidCode);
 }
 challenge.digest = null;
 challenge.verifiedUsername = userData.username;
 userData.email = email;
 return data;
};

exports.authorize = async (data) => {
 const { req, userData } = data;
 const challenge = challenges.get(req.sessionID);
 if (!challenge?.verifiedUsername || challenge.email !== userData.email ||
     challenge.verifiedUsername !== userData.username || challenge.expires <= Date.now()) {
  throw new Error(invalidCode);
 }
 challenges.delete(req.sessionID);
 userData[verifiedRegistration] = true;
 return data;
};

exports.markVerified = async (data) => {
 if (data.data[verifiedRegistration]) data.opts.emailVerification = 'verify';
 return data;
};

exports.markQueued = async (data) => {
 if (data.userData[verifiedRegistration]) {
  const opts = JSON.parse(data.data._opts);
  data.data._opts = JSON.stringify({ ...opts, emailVerification: 'verify' });
 }
 return data;
};
