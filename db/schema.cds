// --- append these entities; do NOT remove existing Sales ---
namespace db;
entity Sales {
  key ID        : UUID;
  Product       : String(80);
  Month         : String(7);   // 'YYYY-MM'
  Quantity      : Integer;
  NetSales      : Decimal(15,2);
  CreatedAt     : Timestamp @default: $now;
}
entity Products {
  key ID       : UUID;
  Name         : String(80);
  Category     : String(40);
  UnitPrice    : Decimal(15,2);
}

entity Customers {
  key ID       : UUID;
  FullName     : String(100);
  City         : String(60);
  Tier         : Integer;       // 1..3
}

entity Orders {
  key ID       : UUID;
  Customer     : Association to Customers;
  OrderDate    : Date;
  Month        : String(7);     // 'YYYY-MM'
  Total        : Decimal(15,2);
}

entity OrderItems {
  key ID       : UUID;
  Order        : Association to Orders;
  Product      : Association to Products;
  Quantity     : Integer;
  NetSales     : Decimal(15,2);
}
