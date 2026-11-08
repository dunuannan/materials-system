'use strict';
// SQLite VACUUM INTO creates a consistent snapshot, including committed WAL data.
const fs = require('fs');
const path = require('path');
const { DatabaseSync } = require('node:sqlite');
const target = process.argv[2];
if (!target) throw new Error('用法：node scripts/backup.js <不存在的备份文件路径>');
const source = path.join(process.env.MATERIALS_DATA_DIR || path.join(__dirname, '..', 'data'), 'materials.db');
const destination = path.resolve(target);
if (!fs.existsSync(source)) throw new Error('源数据库不存在：' + source);
if (fs.existsSync(destination)) throw new Error('备份目标已存在，请使用新的文件名');
const db = new DatabaseSync(source, { readOnly: true });
try { db.prepare('VACUUM INTO ?').run(destination); }
finally { db.close(); }
console.log('备份已创建：' + destination);
