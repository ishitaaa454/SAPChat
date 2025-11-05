// scripts/gen_big_seed.js
'use strict';
const fs = require('fs');
const path = require('path');
const { randomUUID } = require('crypto');

const outDir = path.join('db', 'data');
fs.mkdirSync(outDir, { recursive: true });

const MONTHS = [
  '2025-01','2025-02','2025-03','2025-04','2025-05','2025-06',
  '2025-07','2025-08','2025-09','2025-10','2025-11','2025-12'
];

const PRODUCTS = [
  ['Laptop','Computers',60000], ['Phone','Mobiles',20000], ['Tablet','Tablets',15000],
  ['Headphones','Audio',3000], ['Smartwatch','Wearables',7000], ['Monitor','Displays',12000],
  ['Keyboard','Peripherals',1500], ['Mouse','Peripherals',800], ['Printer','Peripherals',9000],
  ['Camera','Imaging',50000]
];

const CITIES = ['Mumbai','Pune','Delhi','Bengaluru','Chennai','Hyderabad','Kolkata','Ahmedabad','Jaipur','Surat'];

function writeCSV(file, rows) {
  fs.writeFileSync(path.join(outDir, file), rows.join('\n'));
  console.log('wrote', file, rows.length-1, 'rows');
}

function randInt(a,b){ return Math.floor(Math.random()*(b-a+1))+a; }
function pick(arr){ return arr[randInt(0,arr.length-1)]; }

function pad2(n){ return n<10? '0'+n : ''+n; }
function randDateInMonth(ym){ // 'YYYY-MM' -> 'YYYY-MM-DD'
  const [y,m] = ym.split('-').map(Number);
  const d = randInt(1, 28);
  return `${y}-${pad2(m)}-${pad2(d)}`;
}

(function main(){
  // --- Products ---
  const products = PRODUCTS.map(([name,cat,price]) => ({
    ID: randomUUID(), Name: name, Category: cat, UnitPrice: price
  }));
  const prodCSV = ['ID;Name;Category;UnitPrice']
    .concat(products.map(p => `${p.ID};${p.Name};${p.Category};${p.UnitPrice.toFixed(2)}`));
  writeCSV('db-Products.csv', prodCSV);

  // --- Customers (>=120) ---
  const customers = [];
  for (let i=0;i<120;i++){
    customers.push({
      ID: randomUUID(),
      FullName: `Customer ${i+1}`,
      City: pick(CITIES),
      Tier: randInt(1,3)
    });
  }
  const custCSV = ['ID;FullName;City;Tier']
    .concat(customers.map(c => `${c.ID};${c.FullName};${c.City};${c.Tier}`));
  writeCSV('db-Customers.csv', custCSV);

  // --- Orders (>=150) and OrderItems (avg 2-4 per order) ---
  const orders = [];
  const items = [];
  for (let i=0;i<180;i++){
    const cust = pick(customers);
    const Month = pick(MONTHS);
    const OrderDate = randDateInMonth(Month);
    const oid = randomUUID();

    // 2..4 items
    const k = randInt(2,4);
    let total = 0;
    for (let j=0;j<k;j++){
      const prod = pick(products);
      const qty = randInt(1,10);
      const net = qty * prod.UnitPrice;
      items.push({
        ID: randomUUID(),
        Order_ID: oid,
        Product_ID: prod.ID,
        Quantity: qty,
        NetSales: net
      });
      total += net;
    }

    orders.push({
      ID: oid,
      Customer_ID: cust.ID,
      OrderDate,
      Month,
      Total: total
    });
  }

  const ordCSV = ['ID;Customer_ID;OrderDate;Month;Total']
    .concat(orders.map(o => `${o.ID};${o.Customer_ID};${o.OrderDate};${o.Month};${o.Total.toFixed(2)}`));
  writeCSV('db-Orders.csv', ordCSV);

  const itmCSV = ['ID;Order_ID;Product_ID;Quantity;NetSales']
    .concat(items.map(i => `${i.ID};${i.Order_ID};${i.Product_ID};${i.Quantity};${i.NetSales.toFixed(2)}`));
  writeCSV('db-OrderItems.csv', itmCSV);

  // --- Aggregate OrderItems -> Sales (Product x Month), ensure >= 120 rows ---
  // build productId -> productName map
  const prodById = Object.fromEntries(products.map(p => [p.ID, p]));
  const agg = {}; // key: productName|month
  for (const it of items){
    const prodName = prodById[it.Product_ID].Name;
    const ord = orders.find(o => o.ID === it.Order_ID);
    const key = `${prodName}|${ord.Month}`;
    if (!agg[key]) agg[key] = { Product: prodName, Month: ord.Month, Quantity: 0, NetSales: 0 };
    agg[key].Quantity += it.Quantity;
    agg[key].NetSales += it.NetSales;
  }

  // output Sales rows
  const salesRows = Object.values(agg).map(a => ({
    ID: randomUUID(),
    Product: a.Product,
    Month: a.Month,
    Quantity: a.Quantity,
    NetSales: +a.NetSales.toFixed(2),
    CreatedAt: new Date().toISOString()
  }));

  // make sure >= 120 rows (10 products x 12 months); if fewer, sprinkle extras
  const needed = Math.max(0, 120 - salesRows.length);
  for (let i=0;i<needed;i++){
    const p = pick(products).Name;
    const m = pick(MONTHS);
    salesRows.push({
      ID: randomUUID(), Product: p, Month: m,
      Quantity: randInt(1,20),
      NetSales: randInt(2000, 80000),
      CreatedAt: new Date().toISOString()
    });
  }

  // sort for nicer browsing
  salesRows.sort((a,b)=> (a.Month.localeCompare(b.Month) || a.Product.localeCompare(b.Product)));

  const salesCSV = ['ID;Product;Month;Quantity;NetSales;CreatedAt']
    .concat(salesRows.map(r => `${r.ID};${r.Product};${r.Month};${r.Quantity};${r.NetSales.toFixed(2)};${r.CreatedAt}`));
  writeCSV('db-Sales.csv', salesCSV);
})();
