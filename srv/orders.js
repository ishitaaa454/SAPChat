// srv/orders.js
'use strict';

const cds = require('@sap/cds');
const { INSERT, UPDATE, SELECT } = cds.ql;

module.exports = (srv) => {
  // Only attach to DataService
  if (srv.name !== 'DataService') return;

  // Use persistence-level entities (namespace "db")
  const { Orders, OrderItems, Products, Sales } = cds.entities('db');

  srv.on('PlaceOrder', async (req) => {
    const tx = srv.transaction(req);
    const { customer, items = [] } = req.data || {};

    if (!customer || !Array.isArray(items) || !items.length) {
      return req.error(400, 'Provide "customer" and non-empty "items[]"');
    }

    // Fetch product info (Name + UnitPrice)
    const prodIds = items.map(i => i.product);
    const plist = await tx.run(
      SELECT.from(Products).columns('ID', 'Name', 'UnitPrice').where({ ID: { in: prodIds } })
    );
    const pById = Object.fromEntries(plist.map(p => [p.ID, p]));

    // Validate items
    for (const it of items) {
      if (!pById[it.product]) return req.error(400, `Unknown product: ${it.product}`);
      const q = Number(it.quantity);
      if (!Number.isFinite(q) || q <= 0) return req.error(400, `Invalid quantity for ${it.product}`);
    }

    // Order header
    const now = new Date();
    const month = now.toISOString().slice(0, 7); // YYYY-MM
    const orderID = cds.utils.uuid();

    await tx.run(INSERT.into(Orders).entries({
      ID: orderID,
      Customer_ID: customer,             // FK column for association "Customer"
      OrderDate: now.toISOString().slice(0, 10),
      Month: month,
      Total: 0
    }));

    // Insert items, compute totals, and accumulate deltas per product name
    let total = 0;
    const deltas = new Map(); // productName -> { qty, net }

    for (const it of items) {
      const p = pById[it.product];
      const qty = Number(it.quantity);
      const price = Number(p.UnitPrice || 0);
      const net = qty * price;
      total += net;

      await tx.run(INSERT.into(OrderItems).entries({
        ID: cds.utils.uuid(),
        Order_ID: orderID,               // FK column for association "Order"
        Product_ID: it.product,          // FK column for association "Product"
        Quantity: qty,
        NetSales: net
      }));

      const cur = deltas.get(p.Name) || { qty: 0, net: 0 };
      cur.qty += qty; cur.net += net;
      deltas.set(p.Name, cur);
    }

    // Update order total
    await tx.run(UPDATE(Orders).set({ Total: total }).where({ ID: orderID }));

    // Materialize Sales (per productName + month) by incrementing current totals
    for (const [productName, { qty, net }] of deltas.entries()) {
      const existing = await tx.run(
        SELECT.one.from(Sales).columns('ID', 'Quantity', 'NetSales').where({ Product: productName, Month: month })
      );
      if (existing) {
        await tx.run(
          UPDATE(Sales).set({
            Quantity: Number(existing.Quantity || 0) + qty,
            NetSales: Number(existing.NetSales || 0) + net,
            CreatedAt: now
          }).where({ ID: existing.ID })
        );
      } else {
        await tx.run(
          INSERT.into(Sales).entries({
            ID: cds.utils.uuid(),
            Product: productName,
            Month: month,
            Quantity: qty,
            NetSales: net,
            CreatedAt: now
          })
        );
      }
    }

    return { ID: orderID, Total: total };
  });
};
