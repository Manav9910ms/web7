import { get } from "@vercel/blob";

export type Product = {
  barcode: string;
  name: string;
  price: number;
  quantity: number;
  category: string;
  createdAt: string;
  updatedAt: string;
};

const CATALOG_PATH = "myshop/products.json";

export async function readProducts(): Promise<Product[]> {
  const blob = await get(CATALOG_PATH, { access: "private" });
  if (!blob || blob.statusCode !== 200) return [];
  const parsed: unknown = JSON.parse(await new Response(blob.stream).text());
  if (!Array.isArray(parsed)) throw new Error("Product catalogue format is invalid.");
  return parsed as Product[];
}