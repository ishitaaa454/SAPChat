// srv/chat.js
'use strict';

const cds = require('@sap/cds');
const axios = require('axios');
const crypto = require('crypto');
require('dotenv').config();

const { looksLikeChartRequest, buildChartPrompt } = require('./lib/viz-spec');

const PYVIZ_URL = process.env.PYVIZ_URL || 'http://localhost:8001/plot';
const MODEL = process.env.GEMINI_MODEL || 'gemini-2.5-flash';
const GEMINI_URL = `https://generativelanguage.googleapis.com/v1/models/${MODEL}:generateContent`;
const API_KEY = process.env.GEMINI_API_KEY;

/* ---------------- util: robust JSON parse ---------------- */
function parseJsonLoose(raw) {
  if (!raw) return null;
  try { return JSON.parse(raw); } catch {}
  let s = String(raw).trim().replace(/```(?:json)?/gi, '').replace(/```/g, '');
  const start = s.indexOf('{');
  const end = s.lastIndexOf('}');
  if (start !== -1 && end !== -1 && end > start) {
    const sub = s.slice(start, end + 1);
    try { return JSON.parse(sub); } catch {}
  }
  return null;
}

/* ---------------- Gemini helper ---------------- */
async function callGeminiWithBackoff(prompt, { tries = 3, delayMs = 600 } = {}) {
  let lastErr;
  for (let i = 0; i < tries; i++) {
    try {
      const resp = await axios.post(
        GEMINI_URL,
        { contents: [{ parts: [{ text: prompt }]}] },
        { headers: { 'Content-Type': 'application/json', 'x-goog-api-key': API_KEY } }
      );
      const text = resp?.data?.candidates?.[0]?.content?.parts?.[0]?.text;
      if (!text) throw new Error('Empty model response');
      return text.trim();
    } catch (err) {
      lastErr = err;
      if (i < tries - 1) await new Promise(res => setTimeout(res, delayMs * Math.pow(2, i)));
    }
  }
  const status = lastErr?.response?.status || '';
  const body = lastErr?.response?.data || lastErr?.message || String(lastErr);
  throw new Error(`Gemini ${status} ${typeof body === 'string' ? body : JSON.stringify(body)}`);
}

/* ---------------- Schema & SQL helpers ---------------- */
async function getLiveSchemaDDL() {
  const db = await cds.connect.to('db');
  const tables = await db.run(
    `SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name`
  );

  let out = `Tables and columns (from live DB):\n`;
  for (const t of tables) {
    const cols = await db.run(`PRAGMA table_info("${t.name}")`);
    const colList = cols.map(c => c.name).join(', ');
    out += `- ${t.name}: ${colList}\n`;
  }

  out += `\nGuidance:\n- Use ONLY the tables/columns listed above. Do NOT invent new ones.\n`;
  out += `- For monthly trends, prefer an existing Month column; else derive with strftime('%Y-%m', <dateColumn>) AS Month.\n`;
  return out.trim();
}

async function runSql(sql) {
  const db = await cds.connect.to('db');
  return db.run(sql);
}

function buildSQLOnlyPrompt({ schemaDDL, userMessage }) {
  return `
You are a SQL assistant for a SQLite-backed app. ALWAYS reply with raw JSON (no markdown).

Return exactly:
{ "sql": "<SQLite SELECT only>" }

Rules:
- Use ONLY tables/columns that appear in this schema.
- If months or time trend are implied, do proper grouping in SQL.
- No prose, no markdown, JSON only.

Schema:
${schemaDDL}

User request:
${userMessage}
`.trim();
}

function looksLikeRecoverableSqlError(msg = '') {
  return /(no such table|no such column|ambiguous|syntax error|no such function)/i.test(msg);
}

function buildRepairPrompt({ schemaDDL, userMessage, badSql, error, wantChart }) {
  const base = wantChart
    ? buildChartPrompt({ schemaDDL, userMessage })
    : buildSQLOnlyPrompt({ schemaDDL, userMessage });
  return (
    base +
    `

IMPORTANT:
- The previous SQL failed with: ${error}
- Do NOT use any table/column that is not in the schema above.
- Fix the SQL accordingly.`
  );
}

/* ---------------- Chart image helper ---------------- */
async function renderChartPNGBase64(viz_spec, dataRows) {
  try {
    const pngResp = await axios.post(
      PYVIZ_URL,
      { viz_spec, data: dataRows },
      { responseType: 'arraybuffer', timeout: 15000 }
    );
    return Buffer.from(pngResp.data, 'binary').toString('base64');
  } catch (e) {
    console.warn('[pyviz] render failed:', e?.message || e);
    return '';
  }
}

/* ---------------- Viz helpers (new contract) ---------------- */
function hashViz(kind, specOrSchema, rows) {
  const h = crypto.createHash('sha256');
  h.update(kind || '');
  h.update(typeof specOrSchema === 'string' ? specOrSchema : JSON.stringify(specOrSchema || {}));
  h.update(typeof rows === 'string' ? rows : JSON.stringify(rows || []));
  return h.digest('hex').slice(0, 16); // short, stable
}
 
function emptyViz() {
  return {
    viz: {
      viz_id: '',
      viz_kind: 'none',
      title: '',
      viz_spec: '',
      table_schema: '',
      data_rows: '',
      thumb_b64: '',
      saveable: false
    },
    meta: {
      viz_hash: '',
      createdAt: new Date().toISOString()
    }
  };
}

function buildTableSchemaFromRows(rows) {
  const first = rows && rows[0] ? rows[0] : {};
  const cols = Object.keys(first);
  return {
    columns: cols.map(c => ({ key: c, label: c }))
  };
}

/* ---------------- Action handler ---------------- */
module.exports = async function () {
  this.on('Ask', async (req) => {
    try {
      const message = String(req.data.message || '').trim();
      if (!message) {
        return {
          reply: 'Please enter a question.',
          sql: '',
          rows: '[]',
          viz_spec: '',
          chart_b64: '',
          ...emptyViz()
        };
      }
      if (!API_KEY) {
        return {
          reply: 'Missing GEMINI_API_KEY in .env',
          sql: '',
          rows: '[]',
          viz_spec: '',
          chart_b64: '',
          ...emptyViz()
        };
      }

      const schemaDDL = await getLiveSchemaDDL();

      /* ---------- CHART BRANCH ---------- */
      if (looksLikeChartRequest(message)) {
        try {
          const raw = await callGeminiWithBackoff(
            buildChartPrompt({ schemaDDL, userMessage: message })
          );
          const parsed = parseJsonLoose(raw);
          if (!(parsed?.intent === 'chart' && parsed?.sql && parsed?.viz_spec)) {
            throw new Error('Model did not return chart JSON schema');
          }

          try {
            const rowsObj = await runSql(parsed.sql);
            const titleTxt = parsed.viz_spec?.title || 'Chart';

            if (!rowsObj || rowsObj.length === 0) {
              let suggestions = [];
              try {
                const sample = await runSql(`SELECT Name FROM Products ORDER BY Name COLLATE NOCASE LIMIT 12`);
                suggestions = (sample || []).map(r => r.Name);
              } catch {}
              const tip = suggestions.length
                ? ` Try one of these product names:\n• ${suggestions.join('\n• ')}`
                : '';

              const specStr = JSON.stringify(parsed.viz_spec || {});
              const rowsStr = JSON.stringify(rowsObj || []);
              const viz_hash = hashViz('chart', specStr, rowsStr);

              return {
                reply: `Chart request detected — ${titleTxt}, but no data matched that filter.${tip}`,
                sql: parsed.sql,
                rows: rowsStr,
                viz_spec: specStr,
                chart_b64: '',
                viz: {
                  viz_id: viz_hash,
                  viz_kind: 'chart',
                  title: titleTxt,
                  viz_spec: specStr,
                  table_schema: '',
                  data_rows: rowsStr,
                  thumb_b64: '',
                  saveable: false
                },
                meta: {
                  viz_hash,
                  createdAt: new Date().toISOString()
                }
              };
            }

            const chart_b64 = await renderChartPNGBase64(parsed.viz_spec, rowsObj);

            const specStr = JSON.stringify(parsed.viz_spec || {});
            const rowsStr = JSON.stringify(rowsObj || []);
            const viz_hash = hashViz('chart', specStr, rowsStr);

            return {
              reply: `Chart request detected — ${titleTxt}.`,
              sql: parsed.sql,
              rows: rowsStr,
              viz_spec: specStr,
              chart_b64,
              viz: {
                viz_id: viz_hash,
                viz_kind: 'chart',
                title: titleTxt,
                viz_spec: specStr,
                table_schema: '',
                data_rows: rowsStr,
                thumb_b64: chart_b64, // small preview (reuse main image for now)
                saveable: true
              },
              meta: {
                viz_hash,
                createdAt: new Date().toISOString()
              }
            };

          } catch (e) {
            if (looksLikeRecoverableSqlError(e.message)) {
              const repairRaw = await callGeminiWithBackoff(
                buildRepairPrompt({ schemaDDL, userMessage: message, badSql: parsed.sql, error: e.message, wantChart: true })
              );
              const fixed = parseJsonLoose(repairRaw);
              if (fixed?.intent === 'chart' && fixed?.sql && fixed?.viz_spec) {
                const rowsObj = await runSql(fixed.sql);
                const titleTxt = fixed.viz_spec?.title || 'Chart';

                if (!rowsObj || rowsObj.length === 0) {
                  const specStr = JSON.stringify(fixed.viz_spec || {});
                  const rowsStr = JSON.stringify(rowsObj || []);
                  const viz_hash = hashViz('chart', specStr, rowsStr);

                  return {
                    reply: `Chart request detected — ${titleTxt}, but no data matched that filter.`,
                    sql: fixed.sql,
                    rows: rowsStr,
                    viz_spec: specStr,
                    chart_b64: '',
                    viz: {
                      viz_id: viz_hash,
                      viz_kind: 'chart',
                      title: titleTxt,
                      viz_spec: specStr,
                      table_schema: '',
                      data_rows: rowsStr,
                      thumb_b64: '',
                      saveable: false
                    },
                    meta: {
                      viz_hash,
                      createdAt: new Date().toISOString()
                    }
                  };
                }

                const chart_b64 = await renderChartPNGBase64(fixed.viz_spec, rowsObj);

                const specStr = JSON.stringify(fixed.viz_spec || {});
                const rowsStr = JSON.stringify(rowsObj || []);
                const viz_hash = hashViz('chart', specStr, rowsStr);

                return {
                  reply: `Chart request detected — ${titleTxt}.`,
                  sql: fixed.sql,
                  rows: rowsStr,
                  viz_spec: specStr,
                  chart_b64,
                  viz: {
                    viz_id: viz_hash,
                    viz_kind: 'chart',
                    title: titleTxt,
                    viz_spec: specStr,
                    table_schema: '',
                    data_rows: rowsStr,
                    thumb_b64: chart_b64,
                    saveable: true
                  },
                  meta: {
                    viz_hash,
                    createdAt: new Date().toISOString()
                  }
                };
              }
            }
            // unrecoverable
            const specStr = JSON.stringify(parsed?.viz_spec || {});
            return {
              reply: `SQL error: ${e.message}`,
              sql: parsed?.sql || '',
              rows: '[]',
              viz_spec: specStr,
              chart_b64: '',
              ...emptyViz()
            };
          }
        } catch (err) {
          console.warn('[chart] falling back to SQL-only:', err?.message || err);
        }
      }

      /* ---------- SQL-ONLY BRANCH (TABLE) ---------- */
      const sqlRaw = await callGeminiWithBackoff(buildSQLOnlyPrompt({ schemaDDL, userMessage: message }));
      const sqlParsed = parseJsonLoose(sqlRaw);
      const sql = sqlParsed?.sql;
      if (!sql) {
        return {
          reply: "I couldn't generate a valid SQL from your question.",
          sql: '',
          rows: '[]',
          viz_spec: '',
          chart_b64: '',
          ...emptyViz()
        };
      }

      try {
        const rowsObj = await runSql(sql);
        const rowsStr = JSON.stringify(rowsObj ?? [], null, 2);

        // Build minimal table schema for new viz payload
        const tableSchema = buildTableSchemaFromRows(rowsObj);
        const schemaStr = JSON.stringify(tableSchema);
        const viz_hash = hashViz('table', schemaStr, rowsStr);

        return {
          reply: `Here are the results (${rowsObj?.length ?? 0} rows).`,
          sql,
          rows: rowsStr,
          viz_spec: '',
          chart_b64: '',
          viz: {
            viz_id: viz_hash,
            viz_kind: 'table',
            title: 'Query Results',
            viz_spec: '',
            table_schema: schemaStr,
            data_rows: rowsStr,
            thumb_b64: '',
            saveable: (rowsObj && rowsObj.length > 0)
          },
          meta: {
            viz_hash,
            createdAt: new Date().toISOString()
          }
        };
      } catch (e) {
        if (looksLikeRecoverableSqlError(e.message)) {
          const repairRaw = await callGeminiWithBackoff(
            buildRepairPrompt({ schemaDDL, userMessage: message, badSql: sql, error: e.message, wantChart: false })
          );
          const fixed = parseJsonLoose(repairRaw);
          const fixedSql = fixed?.sql;
          if (fixedSql) {
            const rowsObj = await runSql(fixedSql);
            const rowsStr = JSON.stringify(rowsObj ?? [], null, 2);

            const tableSchema = buildTableSchemaFromRows(rowsObj);
            const schemaStr = JSON.stringify(tableSchema);
            const viz_hash = hashViz('table', schemaStr, rowsStr);

            return {
              reply: `Fixed and executed (${rowsObj?.length ?? 0} rows).`,
              sql: fixedSql,
              rows: rowsStr,
              viz_spec: '',
              chart_b64: '',
              viz: {
                viz_id: viz_hash,
                viz_kind: 'table',
                title: 'Query Results',
                viz_spec: '',
                table_schema: schemaStr,
                data_rows: rowsStr,
                thumb_b64: '',
                saveable: (rowsObj && rowsObj.length > 0)
              },
              meta: {
                viz_hash,
                createdAt: new Date().toISOString()
              }
            };
          }
        }
        return {
          reply: `SQL error: ${e.message}`,
          sql,
          rows: '[]',
          viz_spec: '',
          chart_b64: '',
          ...emptyViz()
        };
      }

    } catch (err) {
      console.error(err);
      return {
        reply: `Error: ${err.message}`,
        sql: '',
        rows: '[]',
        viz_spec: '',
        chart_b64: '',
        ...emptyViz()
      };
    }
  });
};
