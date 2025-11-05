/* app/assets/dashboard.js */
'use strict';

/* -------------------- tiny error bubble -------------------- */
function showError(msg){
  let el = document.getElementById('errBubble');
  if (!el) {
    el = document.createElement('div');
    el.id = 'errBubble';
    el.className = 'err-bubble';
    document.body.appendChild(el);
  }
  el.textContent = msg;
  el.style.display = 'block';
}

/* -------------------- helpers -------------------- */
const ODATA_BASE = window.ODATA_BASE || '/data';

async function fetchJSON(url){
  const res = await fetch(url, { headers:{Accept:'application/json'}, credentials:'same-origin' });
  if (!res.ok){
    const t = await res.text();
    const m = `HTTP ${res.status} @ ${url}\n${t.slice(0,300)}`;
    console.error(m);
    showError(m);
    throw new Error(m);
  }
  return res.json();
}
const fetchOData = (path)=> fetchJSON(`${ODATA_BASE}${path}`);

const fmt   = n => new Intl.NumberFormat(undefined,{maximumFractionDigits:0}).format(n||0);
const money = n => new Intl.NumberFormat(undefined,{style:'currency',currency:'USD',maximumFractionDigits:0}).format(n||0);
const sumBy = (a,f)=> a.reduce((s,x)=>s+f(x),0);
const group = (arr,kfn)=> arr.reduce((m,x)=>{const k=kfn(x);(m[k]=m[k]||[]).push(x);return m;},{});
const keyMap = obj => Object.fromEntries(Object.keys(obj||{}).map(k=>[k.toLowerCase(),k]));
const pickProp = (obj, cands)=>{ const km = keyMap(obj||{}); for(const c of cands){ const hit = km[c.toLowerCase()]; if (hit) return hit; } return null; };
const uniqSorted = arr => [...new Set(arr)].sort();

/* -------------------- discover entity sets -------------------- */
async function discoverSets(){
  try {
    const doc = await fetchOData('/');
    const names = (doc.value || []).map(x => x.name || x.url || '').filter(Boolean);
    const pick = (cands)=>{ const low = names.map(n=>n.toLowerCase()); for(const c of cands){ const i=low.indexOf(c.toLowerCase()); if(i>-1) return names[i]; } return null; };
    return {
      sets: {
        Sales:      pick(['Sales','Sale','SalesData']),
        Products:   pick(['Products','Product']),
        Customers:  pick(['Customers','Customer']),
        Orders:     pick(['Orders','Order','PurchaseOrders']),
        OrderItems: pick(['OrderItems','OrderItem','Items','LineItems'])
      },
      names
    };
  } catch {
    const r = await fetch(`${ODATA_BASE}/$metadata`, { credentials:'same-origin' });
    const xml = await r.text();
    const names = Array.from(xml.matchAll(/EntitySet Name="([^"]+)"/g)).map(m=>m[1]);
    const pick = (cands)=>{ const low = names.map(n=>n.toLowerCase()); for(const c of cands){ const i=low.indexOf(c.toLowerCase()); if(i>-1) return names[i]; } return null; };
    return {
      sets: {
        Sales:      pick(['Sales','Sale','SalesData']),
        Products:   pick(['Products','Product']),
        Customers:  pick(['Customers','Customer']),
        Orders:     pick(['Orders','Order','PurchaseOrders']),
        OrderItems: pick(['OrderItems','OrderItem','Items','LineItems'])
      },
      names
    };
  }
}

/* -------------------- load data (no $select) -------------------- */
async function loadAll(){
  const { sets, names } = await discoverSets();
  if (!sets.Sales){
    showError(`Could not find Sales entity set. Available: ${names.join(', ')}`);
    return { sales:[], products:[], orders:[], customers:[] };
  }
  const sales     = (await fetchOData(`/${sets.Sales}?$top=10000`)).value || [];
  let products    = []; try { products   = (await fetchOData(`/${sets.Products}?$top=10000`)).value || []; } catch {}
  let orders      = []; try { orders     = (await fetchOData(`/${sets.Orders}?$top=10000`)).value   || []; } catch {}
  let customers   = []; try { customers  = (await fetchOData(`/${sets.Customers}?$top=10000`)).value|| []; } catch {}
  return { sales, products, orders, customers };
}

/* -------------------- chart helpers (dashboard KPIs) -------------------- */
let charts = [];
function makeChart(ctx, type, data, options){ const c=new Chart(ctx,{type,data,options}); charts.push(c); return c; }
function spark(id, data){
  const ctx = document.getElementById(id);
  if (!ctx) return;
  new Chart(ctx, {
    type:'line',
    data:{ labels:data.map((_,i)=>i+1), datasets:[{ data, tension:.35 }] },
    options:{
      responsive:false,
      elements:{ point:{radius:0} },
      plugins:{ legend:{display:false}, tooltip:{enabled:false} },
      scales:{ x:{display:false}, y:{display:false} }
    }
  });
}

/* -------------------- build dashboard -------------------- */
async function initDashboard(){
  try{
    const { sales, products, orders, customers } = await loadAll();
    if (!sales.length){ showError('No rows in Sales. Make sure your seed data is deployed.'); return; }

    // --- column mapping
    const s0 = sales[0];
    const COL_PRODUCT = pickProp(s0, ['Product','ProductName','Name']);
    const COL_MONTH   = pickProp(s0, ['Month','OrderMonth','Period']);
    const COL_QTY     = pickProp(s0, ['Quantity','Qty','Units']);
    const COL_NET     = pickProp(s0, ['NetSales','Revenue','Amount','Total','Net']);
    if (!COL_PRODUCT || !COL_MONTH || !COL_NET){
      showError(`Sales columns missing. Found: ${Object.keys(s0).join(', ')}; expected Product, Month, NetSales.`);
      return;
    }

    const p0 = products[0] || {};
    const COL_P_NAME = pickProp(p0, ['Name','ProductName']);
    const COL_P_CAT  = pickProp(p0, ['Category','Group']);

    const o0 = orders[0] || {};
    const COL_O_TOTAL = pickProp(o0, ['Total','Amount','OrderTotal','NetSales']);
    const COL_O_CUST  = pickProp(o0, ['Customer_ID','CustomerId','Customer','Customer_id']);

    const c0 = customers[0] || {};
    const COL_C_ID   = pickProp(c0, ['ID','Id','Customer_ID','CustomerId']);
    const COL_C_CITY = pickProp(c0, ['City','Town','Location']);

    // --- KPIs + tiny sparks
    const months = uniqSorted(sales.map(s=>s[COL_MONTH]));
    document.getElementById('kpiProducts').textContent  = fmt(products.length || 0);
    document.getElementById('kpiCustomers').textContent = fmt(customers.length || 0);
    document.getElementById('kpiOrders').textContent    = fmt(orders.length || 0);
    document.getElementById('kpiMonths').textContent    = fmt(months.length);

    const byMonth = group(sales, s=>s[COL_MONTH]);
    const revByMonth = months.map(m => sumBy(byMonth[m], r=>Number(r[COL_NET])||0));
    spark('sparkSales', revByMonth.slice(-12));
    spark('sparkProducts', (products.length?Array.from({length:12}, (_,i)=> (products.length/12)*(i+1)):revByMonth.slice(-12)));
    spark('sparkCustomers', (customers.length?Array.from({length:12}, (_,i)=> (customers.length/12)*(i+1)):revByMonth.slice(-12)));
    spark('sparkOrders', (orders.length?Array.from({length:12}, (_,i)=> (orders.length/12)*(i+1)):revByMonth.slice(-12)));

    // --- maps
    const byProd = group(sales, s=>s[COL_PRODUCT]);
    const prodNames = Object.keys(byProd);
    const prodByName = Object.fromEntries(products.map(p=>[p[COL_P_NAME],p]));
    const custById   = Object.fromEntries(customers.map(c=>[c[COL_C_ID],c]));

    // --- line: revenue by month
    makeChart(document.getElementById('lineMonthly'), 'line', {
      labels: months,
      datasets: [{ label:'Revenue', data: revByMonth, tension:.25, fill:false }]
    }, { plugins:{legend:{display:true}} });

    // --- bar: revenue by product
    const revByProd = prodNames.map(p => sumBy(byProd[p], r=>Number(r[COL_NET])||0));
    makeChart(document.getElementById('barProduct'), 'bar', {
      labels: prodNames,
      datasets: [{ label:'Revenue', data: revByProd }]
    }, { indexAxis:'x', plugins:{legend:{display:false}}, scales:{x:{ticks:{autoSkip:false,maxRotation:60,minRotation:0}}} });

    // --- doughnut: category share (Sales × Products on product name)
    const catTotals = {};
    for (const s of sales){
      const p = prodByName[s[COL_PRODUCT]];
      const cat = p?.[COL_P_CAT] || 'Unknown';
      catTotals[cat] = (catTotals[cat]||0) + (Number(s[COL_NET])||0);
    }
    const catLabels = Object.keys(catTotals);
    const catValues = catLabels.map(k=>catTotals[k]);
    makeChart(document.getElementById('doughCategory'), 'doughnut', {
      labels: catLabels, datasets: [{ data: catValues }]
    }, { plugins:{legend:{position:'bottom'}} });

    // --- heatmap (optional matrix) ---
    try {
      const monthsHM = [...months];
      const byProdHM = byProd;

      const TOP_N = 10;
      const prodOrderHM = Object.entries(byProdHM)
        .map(([name, arr]) => ({ name, rev: sumBy(arr, r => Number(r[COL_NET]) || 0) }))
        .sort((a, b) => b.rev - a.rev)
        .slice(0, TOP_N)
        .map(x => x.name);

      const pmMap = Object.create(null);
      for (const s of sales) {
        const p = s[COL_PRODUCT], m = s[COL_MONTH];
        if (!prodOrderHM.includes(p)) continue;
        pmMap[`${p}||${m}`] = (pmMap[`${p}||${m}`] || 0) + (Number(s[COL_NET]) || 0);
      }

      const matrixData = [];
      for (const p of prodOrderHM) for (const m of monthsHM) {
        matrixData.push({ x: m, y: p, v: pmMap[`${p}||${m}`] || 0 });
      }

      const BINS = [
        { max:  50000,  label: '≤ 50k',     color: '#000000ff' },
        { max: 100000,  label: '50k–100k',  color: '#011029ff' },
        { max: 150000,  label: '100k–150k', color: '#021d5cff' },
        { max: 200000,  label: '150k–200k', color: '#023068ff' },
        { max: 250000,  label: '200k–250k', color: '#154d92ff' },
        { max: 300000,  label: '250k–300k', color: '#3b6daaff' },
        { max: 350000,  label: '300k–350k', color: '#668dbdff' },
        { max: 400000,  label: '350k–400k', color: '#7488a1ff' },
        { max: 450000,  label: '400k–450k', color: '#94a4b6ff' },
        { max: 500000,  label: '450k–500k', color: '#d7dbe0ff' },
        { max: Infinity,label: '≥ 500k',    color: '#f3f6f7ff' }
      ];
      const colorFor = v => (BINS.find(b => v <= b.max) || BINS[BINS.length-1]).color;

      const CELL = 60, GAP = 2, AXIS_X = 90, AXIS_Y = 54;
      const rows = Math.max(1, prodOrderHM.length);
      const cols = Math.max(1, monthsHM.length);

      const heatCanvas = document.getElementById('heatProdMonth');
      heatCanvas.width  = AXIS_X + cols * (CELL + GAP);
      heatCanvas.height = AXIS_Y + rows * (CELL + GAP);

      makeChart(heatCanvas, 'matrix', {
        datasets: [{
          label: 'Revenue',
          data: matrixData,
          parsing: false,
          borderWidth: 1,
          borderColor: 'rgba(255,255,255,0.06)',
          width()  { return CELL; },
          height() { return CELL; },
          backgroundColor(ctx) { return colorFor(ctx.raw.v); }
        }]
      }, {
        responsive: false,
        maintainAspectRatio: false,
        scales: {
          x: { type:'category', labels: monthsHM, offset:true, ticks:{ maxRotation:0, autoSkip:false } },
          y: { type:'category', labels: prodOrderHM, offset:true, reverse:true }
        },
        plugins: {
          legend:{ display:false },
          tooltip:{ callbacks:{ label:c=>`${c.raw.y} • ${c.raw.x}: ${money(c.raw.v)}` } }
        }
      });

      (function renderRangeLegend(canvas, bins){
        const host = canvas.parentElement;
        let el = host.querySelector('.range-legend');
        if (!el) {
          el = document.createElement('div');
          el.className = 'range-legend';
          el.style.cssText = 'display:flex;flex-wrap:wrap;gap:10px;margin-top:8px;font-size:12px;color:#a7b8d9;';
          host.appendChild(el);
        }
        el.innerHTML = bins.map(b =>
          `<span style="display:inline-flex;align-items:center;gap:6px">
             <span style="display:inline-block;width:16px;height:12px;border-radius:3px;background:${b.color};border:1px solid rgba(255,255,255,.15)"></span>
             <span>${b.label}</span>
           </span>`
        ).join('');
      })(heatCanvas, BINS);

    } catch (err) {
      console.error('Heatmap error:', err);
      showError('Heatmap error: ' + err.message);
    }

    // --- table: top products
    const rowsP = prodNames.map(name=>{
      const arr = byProd[name];
      const units = sumBy(arr, r=>Number(r[COL_QTY])||0);
      const rev   = sumBy(arr, r=>Number(r[COL_NET])||0);
      const ap    = units ? (rev/units) : 0;
      return { name, units, rev, ap };
    }).sort((a,b)=>b.rev-a.rev).slice(0,10);
    const tp = document.querySelector('#topProductsTbl tbody'); tp.innerHTML='';
    rowsP.forEach(r=>{
      const tr=document.createElement('tr');
      tr.innerHTML = `<td>${r.name}</td><td>${money(r.rev)}</td><td>${fmt(r.units)}</td><td>${money(r.ap)}</td>`;
      tp.appendChild(tr);
    });

    // --- table: top cities
    const tc = document.querySelector('#topCitiesTbl tbody'); tc.innerHTML='';
    if (orders.length && customers.length && COL_O_TOTAL && COL_O_CUST && COL_C_ID && COL_C_CITY){
      const custMap = Object.fromEntries(customers.map(c=>[c[COL_C_ID],c]));
      const byCity = {};
      for (const o of orders){
        const city = custMap[o[COL_O_CUST]]?.[COL_C_CITY] || 'Unknown';
        byCity[city] = (byCity[city]||0) + (Number(o[COL_O_TOTAL])||0);
      }
      Object.entries(byCity).map(([city,rev])=>({city,rev}))
        .sort((a,b)=>b.rev-a.rev).slice(0,10)
        .forEach(r=>{ const tr=document.createElement('tr'); tr.innerHTML = `<td>${r.city}</td><td>${money(r.rev)}</td>`; tc.appendChild(tr); });
    } else {
      const tr=document.createElement('tr'); tr.innerHTML=`<td colspan="2">Orders/Customers not available or key columns missing.</td>`; tc.appendChild(tr);
    }

  } catch(e){
    console.error(e);
    showError(String(e.message || e));
  }
}

/* -------------------- floating chat -------------------- */
const fab = document.getElementById('fab');
const panel = document.getElementById('panel');
const msgs = document.getElementById('msgs');
const q = document.getElementById('q');
const askBtn = document.getElementById('askBtn');
const closeBtn = document.getElementById('closeBtn');
const toggle = (open) => panel.classList.toggle('open', open);
fab?.addEventListener('click', () => toggle(true));
closeBtn?.addEventListener('click', () => toggle(false));

function clearMsgs(){ if (msgs) msgs.innerHTML = ''; }
const appendMsg = (cls, text) => { if (!msgs) return; const d=document.createElement('div'); d.className='msg '+cls; d.textContent=text; msgs.appendChild(d); msgs.scrollTop=msgs.scrollHeight; };
const showSQL = (sql) => { if (!msgs) return; const p=document.createElement('pre'); p.className='sql'; p.textContent=sql; msgs.appendChild(p); msgs.scrollTop=msgs.scrollHeight; };
const addDivider = () => { if (!msgs) return; const d=document.createElement('div'); d.className='divider'; msgs.appendChild(d); };

let REQ_ID = 0;
function toArrayRows(rowsField){
  if (Array.isArray(rowsField)) return rowsField;
  if (typeof rowsField === 'string') { try { const a=JSON.parse(rowsField); return Array.isArray(a)?a:[]; } catch { return []; } }
  return [];
}

/* ----- build a table element from rows ----- */
function buildTableElement(rows){
  const keys = Object.keys(rows[0] || {});
  const box=document.createElement('div'); box.className='rows';
  const tbl=document.createElement('table');
  const thead=document.createElement('thead'); const trh=document.createElement('tr');
  (keys.length?keys:['(no columns)']).forEach(k=>{ const th=document.createElement('th'); th.textContent=k; trh.appendChild(th); });
  thead.appendChild(trh); tbl.appendChild(thead);
  const tb=document.createElement('tbody');
  if (rows.length) {
    rows.forEach(r=>{ const tr=document.createElement('tr'); keys.forEach(k=>{ const td=document.createElement('td'); td.textContent=r[k]; tr.appendChild(td); }); tb.appendChild(tr); });
  } else {
    const tr=document.createElement('tr'); const td=document.createElement('td'); td.textContent='No rows returned.'; td.colSpan=Math.max(1,keys.length); tr.appendChild(td); tb.appendChild(tr);
  }
  tbl.appendChild(tb); box.appendChild(tbl);
  return box;
}

// CSRF + post
let CSRF = null;
async function fetchCsrf(){
  const res = await fetch('/chat/', { method:'GET', headers:{ 'x-csrf-token':'Fetch', 'Accept':'application/json' }, credentials:'same-origin' });
  CSRF = res.headers.get('x-csrf-token'); return CSRF;
}
async function postJSON(url, body){
  if(!CSRF) await fetchCsrf().catch(()=>{});
  let res = await fetch(url, {
    method:'POST',
    headers:{ 'Content-Type':'application/json','Accept':'application/json','Cache-Control':'no-store','Pragma':'no-cache', ...(CSRF?{'x-csrf-token':CSRF}:{}) },
    credentials:'same-origin',
    body: JSON.stringify(body)
  });
  if (res.status === 403) {
    await fetchCsrf().catch(()=>{});
    res = await fetch(url, {
      method:'POST',
      headers:{ 'Content-Type':'application/json','Accept':'application/json','Cache-Control':'no-store','Pragma':'no-cache', ...(CSRF?{'x-csrf-token':CSRF}:{}) },
      credentials:'same-origin',
      body: JSON.stringify(body)
    });
  }
  const txt = await res.text(); try { return JSON.parse(txt); } catch { throw new Error(`HTTP ${res.status} ${res.statusText}: ${txt.slice(0,200)}`); }
}

const busy = (b)=>{ if(!askBtn||!q) return; askBtn.disabled=q.disabled=b; askBtn.textContent=b?'Asking…':'Ask'; };

async function ask(){
  if (!q) return;
  const text = q.value.trim(); if(!text) return;
  clearMsgs();
  const myId = ++REQ_ID;
  appendMsg('user', text);
  q.value=''; busy(true);
  try{
    const data = await postJSON('/chat/Ask', { message:text });
    if (myId !== REQ_ID) return;

    appendMsg('msg', data.reply || 'OK');
    if (data.sql) showSQL(data.sql);
    addDivider();

    if (data.chart_b64) {
      // widen panel when chart present
      panel?.classList.add('wide');

      let title = 'chart';
      try { if (data.viz_spec) { const v = JSON.parse(data.viz_spec); if (v.title) title = v.title; } } catch {}

      const img = document.createElement('img');
      img.alt = title;
      img.src = `data:image/png;base64,${data.chart_b64}`;
      img.style.maxWidth = '100%';
      img.style.borderRadius = '12px';
      img.style.marginTop = '8px';
      msgs.appendChild(img);

      const a = document.createElement('a');
      a.textContent = 'Download chart';
      a.download = (title || 'chart') + '.png';
      a.href = img.src;
      a.className = 'link';
      a.style.display = 'inline-block';
      a.style.margin = '6px 0 12px';
      msgs.appendChild(a);

      const rows = toArrayRows(data.rows);
      const det = document.createElement('details');
      const sum = document.createElement('summary');
      sum.textContent = `View data (${rows.length} rows)`;
      det.appendChild(sum);
      det.appendChild(buildTableElement(rows));
      msgs.appendChild(det);
      msgs.scrollTop = msgs.scrollHeight;

    } else {
      // shrink back for non-chart responses
      panel?.classList.remove('wide');

      const rows = toArrayRows(data.rows);
      msgs.appendChild(buildTableElement(rows));
      msgs.scrollTop = msgs.scrollHeight;
    }

  } catch(e){
    appendMsg('msg','Error: '+e.message);
  } finally {
    busy(false);
  }
}
askBtn?.addEventListener('click', ask);
q?.addEventListener('keydown', e=>{ if(e.key==='Enter') ask(); });

/* -------------------- bootstrap -------------------- */
fetchCsrf().catch(()=>{});
initDashboard();
