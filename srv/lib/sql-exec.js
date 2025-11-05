// srv/lib/sql-exec.js
'use strict';
const cds = require('@sap/cds');
const Database = require('better-sqlite3');

const ALLOWED = ['Sales','Orders','OrderItems','Products','Customers'];
const PHYS = Object.fromEntries(ALLOWED.map(n => [n, `db_${n}`]));

// --- helpers ---
function normalizeSql(s) {
  let sql = String(s || '').trim();
  sql = sql.replace(/```sql|```/gi, '').trim();         // strip code fences
  const m = sql.match(/select[\s\S]*$/i);               // take from first SELECT
  if (m) sql = m[0].trim();
  sql = sql.replace(/;+\s*$/, '');                      // drop trailing semicolons
  return sql;
}

// capture tables after FROM/JOIN, allowing quotes/aliases/newlines
function extractTables(sql) {
  const tables = [];
  const re = /\b(from|join)\s*(?:\(\s*)?["'`[]?([A-Za-z_][A-Za-z0-9_]*)["'`]]?/gi;
  let m;
  while ((m = re.exec(sql))) tables.push(m[2]);
  return tables;
}
// replace logical or DataService_* names with db_* in FROM/JOIN AND in qualified refs
function mapNames(sql) {
  const ALLOWED = ['Sales','Orders','OrderItems','Products','Customers'];
  const PHYS = Object.fromEntries(ALLOWED.map(n => [n, `db_${n}`]));

  for (const name of ALLOWED) {
    const phys = PHYS[name];

    // 1) FROM/JOIN ... <Name>  or  DataService_<Name>  -> db_<Name>
    const rxFromJoin = new RegExp(`\\b(from|join)\\s+["'\\\`\\[]?(?:DataService_)?${name}["'\\\`\\]]?\\b`, 'gi');
    sql = sql.replace(rxFromJoin, (_m, kw) => `${kw} ${phys}`);

    // 2) ANYWHERE ELSE:  <Name>.col   or  DataService_<Name>.col  -> db_<Name>.col
    const rxQual = new RegExp(`\\b(?:DataService_)?${name}\\s*\\.`, 'g');
    sql = sql.replace(rxQual, `${phys}.`);
  }
  return sql;
}


function guard(sql) {
  if (!/^select\b/i.test(sql)) throw new Error('Only SELECT queries are allowed.');
  if (sql.includes(';')) throw new Error('Only a single statement is allowed.');
  if (/\b(update|insert|delete|create|drop|alter|attach|detach|pragma|vacuum|reindex|replace|truncate|merge)\b/i.test(sql))
    throw new Error('Write/DDL statements are not allowed.');
  if (/\bwith\b/i.test(sql)) throw new Error('CTEs (WITH) are not allowed.');
  if (/\bfrom\s*\(/i.test(sql)) throw new Error('Derived tables/subqueries in FROM are not allowed.');
  if (/\b(union|intersect|except)\b/i.test(sql)) throw new Error('Set operations are not allowed.');

  // allow-list check
  const seen = extractTables(sql);
  if (seen.length === 0) {
    // fallback quick test (handles odd spacing/newlines)
    const quick = new RegExp(`\\b(from|join)\\s+["'\\\`\\[]?(?:DataService_|db_)?(?:${ALLOWED.join('|')})["'\\\`\\]]?\\b`, 'i');
    if (!quick.test(sql)) throw new Error('Query must reference at least one allowed table.');
  } else {
    for (const t of seen) {
      if (t.startsWith('db_')) {
        if (!Object.values(PHYS).includes(t)) throw new Error(`Table ${t} is not allowed.`);
      } else if (t.startsWith('DataService_')) {
        const base = t.replace(/^DataService_/, '');
        if (!ALLOWED.includes(base)) throw new Error(`Table ${t} is not allowed.`);
      } else {
        if (!ALLOWED.includes(t)) throw new Error(`Table ${t} is not allowed.`);
      }
    }
  }
  return sql;
}

// main executor (name kept for compatibility)
function execSalesSelect(inputSql) {
  let sql = normalizeSql(inputSql);
  sql = guard(sql);
  sql = mapNames(sql);

  const dbFile = cds.env?.requires?.db?.credentials?.database || 'db.sqlite';
  const db = new Database(dbFile, { readonly: true, fileMustExist: true });
  try {
    const rows = db.prepare(sql).all();
    return JSON.stringify(rows);
  } finally {
    db.close();
  }
}

module.exports = { execSalesSelect, normalizeSql, guard };
