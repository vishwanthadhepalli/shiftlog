'use strict';
// Node store: the shared store logic persisted to a JSON file in DATA_DIR.
// If DATA_DIR is not writable, everything stays in memory.

const fs = require('fs');
const path = require('path');
const { createStore, freshDb } = require('./store-core');

const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, '..', 'data');
const FILE = path.join(DATA_DIR, 'shiftlog.json');

function save(db) {
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.writeFileSync(FILE, JSON.stringify(db, null, 2));
  } catch {
    /* read-only filesystem: stay in memory */
  }
}

let db;
try {
  db = JSON.parse(fs.readFileSync(FILE, 'utf8'));
} catch {
  db = freshDb();
  save(db);
}

module.exports = createStore(db, save);
