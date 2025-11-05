// srv/data.cds
using { db as my } from '../db/schema';

service DataService @(path:'/data') {
  entity Sales      as projection on my.Sales;
  entity Products   as projection on my.Products;
  entity Customers  as projection on my.Customers;
  entity Orders     as projection on my.Orders;
  entity OrderItems as projection on my.OrderItems;

  action RunSQL(query : String) returns String; // unchanged
}
