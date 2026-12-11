import { NextResponse } from "next/server";
import { readProducts } from "@/lib/products";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const products = await readProducts();
    const visible = products.filter((p) => Number.isFinite(p.price) && p.price >= 0 && p.quantity > 0)
      .map(({ barcode, name, price, quantity, category }) => ({ barcode, name, price, quantity, category }));
    return NextResponse.json({ products: visible }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return NextResponse.json({ error: "Product catalogue is temporarily unavailable." }, { status: 503 });
  }
}