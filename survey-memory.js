'use strict';

const { createHash, randomUUID } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const LIMIT = 256;
const fingerprint = (value) => createHash('sha256').update(value).digest('hex');

function createSurveyMemory(directory) {
  const fileFor = (login) => path.join(directory, fingerprint(login) + '.json');
  const advanceFile = (login) => path.join(directory, fingerprint(login) + '.auto-advance');
  function read(file) {
    try {
      return new Map(JSON.parse(fs.readFileSync(file, 'utf8')));
    } catch (error) {
      if (error.code === 'ENOENT') return new Map();
      throw error;
    }
  }

  function questionKey(page, choices) {
    return fingerprint(JSON.stringify([page.question, !!page.multiple, choices]));
  }

  return {
    autoAdvanceEnabled(login) {
      return fs.existsSync(advanceFile(login));
    },
    setAutoAdvance(login, enabled) {
      if (enabled) {
        fs.mkdirSync(directory, { recursive: true, mode: 0o700 });
        fs.writeFileSync(advanceFile(login), '', { mode: 0o600 });
      } else {
        fs.rmSync(advanceFile(login), { force: true });
      }
    },
    recall(login, page) {
      if (!page.choices) return undefined;
      const choices = [...page.choices].sort();
      const index = read(fileFor(login)).get(questionKey(page, choices));
      return Number.isInteger(index) && index >= 0 ? choices[index] : undefined;
    },
    save(login, page, label) {
      const choices = [...page.choices].sort();
      const index = choices.indexOf(label);
      if (index < 0) return;
      fs.mkdirSync(directory, { recursive: true, mode: 0o700 });
      const file = fileFor(login);
      const entries = read(file);
      const key = questionKey(page, choices);
      entries.delete(key);
      entries.set(key, index);
      const temporary = file + '.' + randomUUID();
      try {
        fs.writeFileSync(temporary, JSON.stringify([...entries].slice(-LIMIT)), { mode: 0o600, flag: 'wx' });
        fs.renameSync(temporary, file);
      } finally {
        fs.rmSync(temporary, { force: true });
      }
    },
    forget(login) {
      fs.rmSync(fileFor(login), { force: true });
    },
  };
}

module.exports = { createSurveyMemory };
