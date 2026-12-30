// SPDX-License-Identifier: MPL-2.0
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(
  path.join(__dirname, '..', 'src', 'Errors.gs'),
  'utf8'
);
const context = vm.createContext({});
vm.runInContext(source, context, { filename: 'Errors.gs' });

const querySecretMessage = context.missatgeErrorSenseSecrets(
  new Error('Fetch failed: https://example.invalid/?key=private-map-secret&x=1')
);
assert.match(querySecretMessage, /key=\[REDACTED\]/);
assert.doesNotMatch(querySecretMessage, /private-map-secret/);

const syntheticApiKey = ['AIza', 'SyA1234567890abcdefghijklmnopqrst'].join('');
const geminiKeyMessage = context.missatgeErrorSenseSecrets(
  new Error('Gemini rejected key ' + syntheticApiKey)
);
assert.match(geminiKeyMessage, /\[REDACTED_API_KEY\]/);
assert.doesNotMatch(geminiKeyMessage, /AIzaSyA1234567890/);

const recipientMessage = context.missatgeErrorSenseSecrets(
  new Error('Invalid recipient: private.reader@example.com')
);
assert.match(recipientMessage, /\[REDACTED_EMAIL\]/);
assert.doesNotMatch(recipientMessage, /private\.reader@example\.com/);

const original = new Error('temporary failure?key=another-secret');
original.retryable = true;
original.httpStatus = 503;
original.retryAfterMs = 15000;
const safeError = context.crearErrorSenseSecrets(original);
assert.equal(safeError.retryable, true);
assert.equal(safeError.httpStatus, 503);
assert.equal(safeError.retryAfterMs, 15000);
assert.doesNotMatch(safeError.message, /another-secret/);

const errorSource = fs.readFileSync(
  path.join(__dirname, '..', 'src', 'Errors.gs'),
  'utf8'
);
const retrySource = fs.readFileSync(
  path.join(__dirname, '..', 'src', 'Reintents.gs'),
  'utf8'
);
const loggedMessages = [];
const retryContext = vm.createContext({
  GmailApp: {
    sendEmail() {
      throw new Error('Invalid recipient: private.reader@example.com');
    }
  },
  Logger: { log(message) { loggedMessages.push(String(message)); } },
  comprovarEmailEnviatAmbEspera() { return true; }
});
vm.runInContext(errorSource, retryContext, { filename: 'Errors.gs' });
vm.runInContext(retrySource, retryContext, { filename: 'Reintents.gs' });
assert.throws(
  () => retryContext.enviarEmailAmbReintents('test.sender@example.com', 'subject', 'body', {}),
  /Invalid recipient/
);
assert.equal(loggedMessages.length, 1);
assert.doesNotMatch(loggedMessages[0], /private\.reader@example\.com/);
assert.match(loggedMessages[0], /\[REDACTED_EMAIL\]/);


const sentCheckSource = fs.readFileSync(
  path.join(__dirname, '..', 'src', 'Enviament.gs'),
  'utf8'
);
const sentCheckLogs = [];
const sentCheckContext = vm.createContext({
  GmailApp: {
    search() {
      throw new Error('Mailbox lookup failed for private.reader@example.com');
    }
  },
  Logger: { log(message) { sentCheckLogs.push(String(message)); } }
});
vm.runInContext(errorSource, sentCheckContext, { filename: 'Errors.gs' });
vm.runInContext(sentCheckSource, sentCheckContext, { filename: 'Enviament.gs' });
assert.equal(sentCheckContext.comprovarEmailEnviat('subject'), null);
assert.equal(sentCheckLogs.length, 1);
assert.doesNotMatch(sentCheckLogs[0], /private\.reader@example\.com/);
assert.match(sentCheckLogs[0], /\[REDACTED_EMAIL\]/);

console.log('PASS error-message secret redaction and retry metadata preservation');
