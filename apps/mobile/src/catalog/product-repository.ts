import * as Crypto from 'expo-crypto';
import {
  productCreatedPayloadSchema,
  productUpdatedPayloadSchema,
  type ProductCreatedPayload,
  type SyncOperation,
} from '@inventario/contracts';
import type { AuthSession } from '@inventario/contracts';

import { getDatabase } from '../database/database';

export interface Product extends ProductCreatedPayload {
  readonly createdAt: string;
  readonly version:number;
}

export interface CreateProductInput {
  readonly sku: string;
  readonly name: string;
  readonly salePriceCupMinor: string;
  readonly minimumStock: string;
  readonly baseUnit: string;
  readonly barcode: string | null;
  readonly category?: string | null;
  readonly imageUri?: string | null;
  readonly unitKind?: ProductCreatedPayload['unitKind'];
  readonly attributes?: Record<string, string>;
  readonly unitsPerPackage?: string;
  readonly parentProductId?: string | null;
}

export async function createProduct(
  identity: AuthSession,
  input: CreateProductInput,
): Promise<Product> {
  const database = await getDatabase();
  const occurredAt = new Date().toISOString();
  const payload = productCreatedPayloadSchema.parse({
    ...input,
    productId: Crypto.randomUUID(),
  });
  const operation: SyncOperation = {
    operationId: Crypto.randomUUID(),
    businessId: identity.businessId,
    deviceId: identity.deviceId,
    userId: identity.userId,
    schemaVersion: 1,
    type: 'product.created',
    occurredAt,
    payload,
  };

  await database.withTransactionAsync(async () => {
    await insertProduct(database, identity.businessId, payload, occurredAt);
    await database.runAsync(
      `insert into sync_outbox (
         operation_id, business_id, device_id, user_id, schema_version,
         operation_type, occurred_at, payload
       ) values (?, ?, ?, ?, ?, ?, ?, ?)`,
      operation.operationId,
      operation.businessId,
      operation.deviceId,
      operation.userId,
      operation.schemaVersion,
      operation.type,
      operation.occurredAt,
      JSON.stringify(operation.payload),
    );
  });

  return { ...payload, createdAt: occurredAt,version:1 };
}

export async function listProducts(businessId: string): Promise<Product[]> {
  const database = await getDatabase();
  const rows = await database.getAllAsync<{
    id: string;
    sku: string;
    name: string;
    sale_price_cup_minor: string;
    minimum_stock: string;
    base_unit: string;
    barcode: string | null;
    category: string | null;
    image_uri: string | null;
    unit_kind: ProductCreatedPayload['unitKind'];
    attributes: string;
    units_per_package: string;
    parent_product_id: string | null;
    created_at: string;
    version:number;
  }>(
    `select id, sku, name, sale_price_cup_minor, minimum_stock,
            base_unit, barcode, category, image_uri, unit_kind, attributes,
            units_per_package, parent_product_id, created_at, version
       from products
      where business_id = ?
      order by name collate nocase`,
    businessId,
  );

  return rows.map((row) => ({
    productId: row.id,
    sku: row.sku,
    name: row.name,
    salePriceCupMinor: row.sale_price_cup_minor,
    minimumStock: row.minimum_stock,
    baseUnit: row.base_unit,
    barcode: row.barcode,
    category: row.category,
    imageUri: row.image_uri,
    unitKind: row.unit_kind,
    attributes: JSON.parse(row.attributes) as Record<string, string>,
    unitsPerPackage: row.units_per_package,
    parentProductId: row.parent_product_id,
    createdAt: row.created_at,
    version:row.version,
  }));
}

export async function updateProduct(identity:AuthSession,current:Product,input:CreateProductInput):Promise<void>{const database=await getDatabase();const product=productCreatedPayloadSchema.parse({...input,productId:current.productId});const previous=productCreatedPayloadSchema.parse(current);const payload=productUpdatedPayloadSchema.parse({product,previous,expectedVersion:current.version});const operation:SyncOperation={operationId:Crypto.randomUUID(),businessId:identity.businessId,deviceId:identity.deviceId,userId:identity.userId,schemaVersion:1,type:'product.updated',occurredAt:new Date().toISOString(),payload};await database.withTransactionAsync(async()=>{await applyProductUpdate(identity.businessId,payload);await database.runAsync(`insert into sync_outbox(operation_id,business_id,device_id,user_id,schema_version,operation_type,occurred_at,payload) values(?,?,?,?,1,?,?,?)`,operation.operationId,operation.businessId,operation.deviceId,operation.userId,operation.type,operation.occurredAt,JSON.stringify(payload));});}

export async function applyRemoteProductUpdate(businessId:string,payload:unknown):Promise<void>{await applyProductUpdate(businessId,productUpdatedPayloadSchema.parse(payload));}

async function applyProductUpdate(businessId:string,payload:import('@inventario/contracts').ProductUpdatedPayload){const database=await getDatabase();const product=payload.product;const result=await database.runAsync(`update products set sku=?,name=?,sale_price_cup_minor=?,minimum_stock=?,base_unit=?,barcode=?,category=?,image_uri=?,unit_kind=?,attributes=?,units_per_package=?,parent_product_id=?,version=? where business_id=? and id=? and version<=?`,product.sku,product.name,product.salePriceCupMinor,product.minimumStock,product.baseUnit,product.barcode,product.category,product.imageUri,product.unitKind,JSON.stringify(product.attributes),product.unitsPerPackage,product.parentProductId,payload.expectedVersion+1,businessId,product.productId,payload.expectedVersion);if(result.changes===0){const existing=await database.getFirstAsync<{version:number}>('select version from products where business_id=? and id=?',businessId,product.productId);if(!existing||existing.version<payload.expectedVersion+1)throw new Error('El producto cambió en otro teléfono');}}

export async function applyRemoteProduct(
  businessId: string,
  payload: unknown,
  occurredAt: string,
): Promise<void> {
  const parsed = productCreatedPayloadSchema.parse(payload);
  const database = await getDatabase();
  await database.runAsync(
    `insert into products (
       id, business_id, sku, name, sale_price_cup_minor,
       minimum_stock, base_unit, barcode, created_at
       , category, image_uri, unit_kind, attributes, units_per_package, parent_product_id
     ) values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     on conflict do nothing`,
    parsed.productId,
    businessId,
    parsed.sku,
    parsed.name,
    parsed.salePriceCupMinor,
    parsed.minimumStock,
    parsed.baseUnit,
    parsed.barcode,
    occurredAt,
    parsed.category,
    parsed.imageUri,
    parsed.unitKind,
    JSON.stringify(parsed.attributes),
    parsed.unitsPerPackage,
    parsed.parentProductId,
  );
}

async function insertProduct(
  database: Awaited<ReturnType<typeof getDatabase>>,
  businessId: string,
  product: ProductCreatedPayload,
  createdAt: string,
): Promise<void> {
  await database.runAsync(
    `insert into products (
       id, business_id, sku, name, sale_price_cup_minor,
       minimum_stock, base_unit, barcode, created_at
       , category, image_uri, unit_kind, attributes, units_per_package, parent_product_id
     ) values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    product.productId,
    businessId,
    product.sku,
    product.name,
    product.salePriceCupMinor,
    product.minimumStock,
    product.baseUnit,
    product.barcode,
    createdAt,
    product.category,
    product.imageUri,
    product.unitKind,
    JSON.stringify(product.attributes),
    product.unitsPerPackage,
    product.parentProductId,
  );
}
