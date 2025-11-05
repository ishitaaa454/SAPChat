// srv/lib/viz-spec.js
'use strict';

/**
 * Detect chart-y requests.
 */
const CHART_RX =
  /\b(chart|graph|plot|visuali[sz]e|line\s*chart|bar\s*chart|area|scatter|pie|trend|time[-\s]?series|report|heatmap)\b/i;

exports.looksLikeChartRequest = (msg = '') => CHART_RX.test(msg);

/**
 * Very lightweight intent extractor:
 * - Finds grouping hints in the user's text (e.g., "by product", "per customer").
 * - Maps them to real column names that exist in the live schema text.
 *
 * We keep this heuristic and schema-driven so it works without changing chat.js.
 */
function detectGroupBy(userMessage = '', schemaDDL = '') {
  const wantTime =
    /\b(month|monthly|date|daily|weekly|year|yearly|time\s*series|timeline|over\s*time)\b/i.test(
      userMessage
    );

  // Candidate semantic groups -> possible column names (in order of preference)
  const CANDIDATES = [
    { key: 'Product', synonyms: /\b(product|sku|item)\b/i, cols: ['Product', 'ProductName', 'Name', 'Product_ID'] },
    { key: 'Customer', synonyms: /\b(customer|client|buyer)\b/i, cols: ['Customer', 'CustomerName', 'Name', 'Customer_ID'] },
    { key: 'Category', synonyms: /\b(category|segment|class)\b/i, cols: ['Category', 'ProductCategory', 'CategoryName'] },
    { key: 'Region', synonyms: /\b(region|state|province|area)\b/i, cols: ['Region', 'State', 'Province', 'Area'] },
    { key: 'Country', synonyms: /\b(country|nation)\b/i, cols: ['Country'] },
    { key: 'City', synonyms: /\b(city|town)\b/i, cols: ['City'] }
  ];

  const requested = [];
  for (const c of CANDIDATES) {
    if (c.synonyms.test(userMessage)) requested.push(c);
    // explicit "by <key>"
    if (new RegExp(`\\bby\\s+${c.key}\\b`, 'i').test(userMessage)) {
      if (!requested.includes(c)) requested.push(c);
    }
  }

  // Map requested semantic groups to actual columns that exist in schema text
  const groupByCols = [];
  const hasColInSchema = (col) => new RegExp(`\\b${escapeRx(col)}\\b`, 'i').test(schemaDDL);

  for (const r of requested) {
    const col = r.cols.find((name) => hasColInSchema(name));
    if (col) groupByCols.push(col);
  }

  // If user did NOT ask time, we will actively DISALLOW introducing Month.
  // If user DID ask time/trend, we’ll allow Month derivation in the prompt rules.
  return { groupByCols, wantTime };
}

function escapeRx(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Build the chart prompt with guardrails:
 * - Enforce GROUP BY the detected categorical fields (e.g., Product).
 * - Forbid adding Month/time unless user explicitly asked for time/trend.
 * - Align viz_spec.x with the first groupBy column when present.
 */
exports.buildChartPrompt = ({ schemaDDL, userMessage }) => {
  const { groupByCols, wantTime } = detectGroupBy(userMessage, schemaDDL);

  const groupHint = groupByCols.length
    ? `Detected grouping intent: group strictly by ${groupByCols.join(', ')}.`
    : 'No categorical grouping explicitly requested.';

  const xAxisRule = groupByCols.length
    ? `- Set "x" to "${groupByCols[0]}" (categorical axis).`
    : `- If the user asked for time, use Month on x; otherwise choose a categorical dimension present in the query.`

  const timeRule = wantTime
    ? `- Time was explicitly requested. You MAY use Month (existing Month column or derive strftime('%Y-%m', <dateCol>) AS Month).`
    : `- Time was NOT requested. DO NOT introduce Month or any time derivation. DO NOT group by Month.`

  const groupByRule = groupByCols.length
    ? `- Your SQL MUST include GROUP BY ${groupByCols.join(', ')} and return that column in the SELECT.`
    : `- If no categorical grouping was requested, do NOT add GROUP BY unless necessary for an aggregate; prefer a simple aggregate or a single grouping that matches the user's words.`

  const titleRule = groupByCols.length
    ? `- Title should reflect the grouping, e.g., "Net Sales by ${groupByCols[0]}".`
    : `- Title should be short and reflect the measure and dimension.`

  return `
You are a data assistant for a SQLite-backed app. ALWAYS reply with RAW JSON (no markdown).

${groupHint}

Respond with EXACTLY one of the following JSON shapes:

# If the user asks for a chart/graph/report:
{
  "intent": "chart",
  "sql": "<SQLite SELECT only>",
  "viz_spec": {
    "chart_type": "bar" | "line" | "area" | "scatter" | "pie",
    "x": "<x-axis column>",
    "y": "<numeric metric column>",
    "title": "<short title>",
    "filters": [{"column":"...", "op":"=", "value":"..."}],
    "notes": "<optional>"
  }
}

# Otherwise (no chart intent):
{ "intent": "sql", "sql": "<SQLite SELECT only>" }

STRICT RULES:
- Use ONLY tables/columns that appear in the provided schema.
- ${groupByRule}
- ${timeRule}
- ${xAxisRule}
- The y field must be a sensible numeric metric (e.g., NetSales, Amount, Total, or SUM(Quantity * UnitPrice) if appropriate).
- Prefer a BAR chart when the x-axis is categorical (e.g., Product, Category).
- Do NOT invent columns or tables.
- Titles must be short.

JOIN HINTS (if needed, infer from schema):
- OrderItems.Product_ID = Products.ID
- OrderItems.Order_ID   = Orders.ID

SCHEMA (live DB):
${schemaDDL}

USER REQUEST:
${userMessage}
`.trim();
};

// (Optional) export the detector for future use elsewhere
exports.__detectGroupBy = detectGroupBy;
