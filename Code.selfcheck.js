const fs = require('fs');
const vm = require('vm');
const assert = require('assert');
const path = require('path');

const cells = {};
const sheet = {
  getLastRow: () => 3,
  getLastColumn: () => 12,
  getRange: (row, col, numRows, numCols) => {
    const rows = numRows || 1;
    const cols = numCols || 1;
    return {
      getValue: () => cells[row + ':' + col] || '',
      getValues: () =>
        Array.from({ length: rows }, (_, i) =>
          Array.from({ length: cols }, (_, j) => cells[row + i + ':' + (col + j)] || '')
        ),
      setValue: (v) => {
        cells[row + ':' + col] = v;
      },
      setValues: (vals) => {
        vals.forEach((r, i) =>
          r.forEach((v, j) => {
            cells[row + i + ':' + (col + j)] = v;
          })
        );
      },
      setDataValidation: () => {},
    };
  },
};
let lastResponse = '';
const ctx = {
  console,
  Date,
  Math,
  JSON,
  Number,
  String,
  Array,
  Error,
  isFinite,
  SpreadsheetApp: {
    getActiveSpreadsheet: () => ({
      getSheetByName: (name) => (name === 'Data' ? sheet : null),
      getUrl: () => 'https://docs.google.com/spreadsheets/d/test',
    }),
    newDataValidation: () => ({
      requireValueInList() {
        return this;
      },
      setAllowInvalid() {
        return this;
      },
      build: () => ({}),
    }),
  },
  LockService: {
    getScriptLock: () => ({ waitLock() {}, releaseLock() {} }),
  },
  PropertiesService: {
    getScriptProperties: () => ({ getProperty: (k) => (k === 'ADMIN_PASSWORD' ? 'secret' : null) }),
  },
  ContentService: {
    MimeType: { JSON: 'application/json' },
    createTextOutput: (text) => ({
      setMimeType() {
        lastResponse = text;
        return this;
      },
    }),
  },
  Session: { getScriptTimeZone: () => 'UTC' },
  Utilities: {
    formatDate: (date, tz, fmt) => {
      const d = new Date(date);
      return (
        String(d.getDate()).padStart(2, '0') +
        '/' +
        String(d.getMonth() + 1).padStart(2, '0') +
        '/' +
        d.getFullYear()
      );
    },
  },
};

vm.createContext(ctx);
vm.runInContext(fs.readFileSync(path.join(__dirname, 'Code.gs'), 'utf8'), ctx);

const call = (fn, ...args) => JSON.parse(JSON.stringify(ctx[fn](...args)));

// GET route is public
lastResponse = '';
ctx.doGet({ parameter: { action: 'getStatusLogs' } });
assert.deepStrictEqual(JSON.parse(lastResponse), { status: 'success', data: {} });

// POST requires admin password
ctx.doPost({
  postData: { contents: JSON.stringify({ action: 'addStatusLog', password: 'wrong', rowIndex: 2, data: { title: 'X', status: 'passed' } }) },
});
assert.strictEqual(JSON.parse(lastResponse).code, 'UNAUTHORIZED');

// POST addStatusLog writes Data!L and returns the updated list
ctx.doPost({
  postData: {
    contents: JSON.stringify({
      action: 'addStatusLog',
      password: 'secret',
      rowIndex: 2,
      data: { title: 'SKD', status: 'passed', date: '2026-11-02', detail: 'Skor 412' },
    }),
  },
});
let res = JSON.parse(lastResponse);
assert.strictEqual(res.status, 'success');
assert.strictEqual(res.data.statusLogs.length, 1);
assert.strictEqual(cells['1:12'], 'Status Log');

const added = call('addStatusLog', 2, { title: 'SKB', status: 'progress' });
assert.strictEqual(added.statusLogs.length, 2);
assert.deepStrictEqual(call('getStatusLogs')['2'].map((e) => e.title), ['SKD', 'SKB']);
assert.strictEqual(call('getStatusLogs')['3'], undefined);

// validation
assert.throws(() => ctx.addStatusLog(2, { title: 'X', status: 'bogus' }), /Invalid status/);
assert.throws(() => ctx.addStatusLog(2, { title: '', status: 'passed' }), /required/);
assert.throws(() => ctx.addStatusLog(2, { title: 'X', status: 'passed', date: '02/11/2026' }), /Invalid status log date/);
assert.throws(() => ctx.addStatusLog(9, { title: 'X', status: 'passed' }), /not found/);
assert.throws(() => ctx.deleteStatusLog(2, 0), /ID/);

// DELETE route removes the entry
ctx.doPost({
  postData: { contents: JSON.stringify({ action: 'deleteStatusLog', password: 'secret', rowIndex: 2, id: added.statusLogs[1].id }) },
});
res = JSON.parse(lastResponse);
assert.strictEqual(res.data.statusLogs.length, 1);
assert.strictEqual(res.data.statusLogs[0].title, 'SKD');

// getAllApplications exposes statusLogs
cells['2:1'] = 'Management Trainee';
cells['2:2'] = 'Bank Jatim';
cells['2:4'] = '16/10/2026';
cells['2:5'] = 'Interview';
cells['2:6'] = 'Applied';
cells['2:9'] = 'In Progress';
cells['2:10'] = Date.now();
const apps = call('getAllApplications');
assert.strictEqual(apps.length, 1);
assert.strictEqual(apps[0].statusLogs.length, 1);
assert.strictEqual(apps[0].statusLogs[0].title, 'SKD');

// editing without a testDate field keeps the legacy Test Date value and status logs
cells['2:7'] = '20/10/2026';
cells['2:11'] = 123;
call('updateApplication', 2, {
  position: 'Management Trainee',
  company: 'Bank Jatim',
  dateApplied: '2026-10-16',
  progress: 'Interview',
  status: 'Applied',
  condition: 'In Progress',
  note: 'Updated note',
});
assert.strictEqual(cells['2:7'], '20/10/2026');
assert.strictEqual(cells['2:9'], 'In Progress');
assert.strictEqual(cells['2:11'], 123);
assert.strictEqual(JSON.parse(cells['2:12'])[0].title, 'SKD');

// malformed JSON / invalid fields are sanitized
cells['2:12'] = JSON.stringify([{ id: 1, title: 'A', status: 'nope', date: 'bad' }]);
const sanitized = call('getStatusLogs')['2'][0];
assert.strictEqual(sanitized.status, 'pending');
assert.strictEqual(sanitized.date, '');

// deleting last log clears the cell and the map entry
const lastId = call('getStatusLogs')['2'][0].id;
assert.strictEqual(call('deleteStatusLog', 2, lastId).statusLogs.length, 0);
assert.strictEqual(cells['2:12'], '');
assert.strictEqual(call('getStatusLogs')['2'], undefined);

console.log('Code.gs self-check passed');
