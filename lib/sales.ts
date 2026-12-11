import { get, put } from "@vercel/blob";

export type SaleItem = { barcode: string; name: string; price: number; quantity: number; lineTotal: number };
export type Sale = {
  id: string;
  items: SaleItem[];
  total: number;
  createdAt: string;
  paymentId?: string;
  orderId?: string;
  channel?: "online" | "counter";
  customer?: { name: string; phone: string; email?: string; address?: string };
};
const SALES_PATH = "myshop/sales.json";

export async function readSales(): Promise<Sale[]> {
  const blob = await get(SALES_PATH, { access: "private" });
  if (!blob || blob.statusCode !== 200) return [];
  const parsed: unknown = JSON.parse(await new Response(blob.stream).text());
  if (!Array.isArray(parsed)) throw new Error("Sales data format is invalid.");
  return parsed as Sale[];
}

export async function writeSales(sales: Sale[]) {
  await put(SALES_PATH, JSON.stringify(sales, null, 2), {
    access: "private", allowOverwrite: true, contentType: "application/json"
  });
}