import { NextResponse } from "next/server";
import { readProducts } from "@/lib/products";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    if (!process.env.BLOB_READ_WRITE_TOKEN) {
      return NextResponse.json({ error: "Blob is not connected to this Vercel project. Add BLOB_READ_WRITE_TOKEN or connect the existing Blob store." }, { status: 503 });
    }
    const products = await readProducts();
    const visible = products.filter((p) => Number.isFinite(p.price) && p.price >= 0 && p.quantity > 0)
      .map(({ barcode, name, price, quantity, category }) => ({ barcode, name, price, quantity, category }));
    return NextResponse.json({ products: visible }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("Storefront product catalogue read failed:", error);
    return NextResponse.json({ error: "Could not read the shared MyShop Blob catalogue. Check that web7 is connected to the same Blob store and that BLOB_READ_WRITE_TOKEN is valid." }, { status: 503 });
  }
}