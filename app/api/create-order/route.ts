import { NextRequest, NextResponse } from "next/server";
import { readProducts } from "@/lib/products";
import { put } from "@vercel/blob";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function razorpayAuth() {
  const id = process.env.RAZORPAY_KEY_ID;
  const secret = process.env.RAZORPAY_KEY_SECRET;
  if (!id || !secret) throw new Error("Razorpay is not configured. Add RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET.");
  return { id, secret, authorization: "Basic " + Buffer.from(id + ":" + secret).toString("base64") };
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    if (!Array.isArray(body.items) || body.items.length < 1 || body.items.length > 50) {
      return NextResponse.json({ error: "Your cart is empty or contains too many items." }, { status: 400 });
    }
    const requested = new Map<string, number>();
    for (const entry of body.items) {
      const barcode = typeof entry?.barcode === "string" ? entry.barcode.trim() : "";
      const quantity = Number(entry?.quantity);
      if (!barcode || !Number.isInteger(quantity) || quantity < 1 || quantity > 100) {
        return NextResponse.json({ error: "A cart item has an invalid quantity." }, { status: 400 });
      }
      requested.set(barcode, (requested.get(barcode) ?? 0) + quantity);
    }

    const products = await readProducts();
    const items: { barcode: string; name: string; price: number; quantity: number; lineTotal: number }[] = [];
    for (const [barcode, quantity] of requested) {
      const product = products.find((p) => p.barcode === barcode);
      if (!product) return NextResponse.json({ error: "A product in your cart is no longer available." }, { status: 404 });
      if (quantity > product.quantity) return NextResponse.json({ error: "Only " + product.quantity + " units of " + product.name + " are available." }, { status: 409 });
      items.push({ barcode, name: product.name, price: product.price, quantity, lineTotal: Number((product.price * quantity).toFixed(2)) });
    }
    const total = Number(items.reduce((sum, item) => sum + item.lineTotal, 0).toFixed(2));
    if (!Number.isFinite(total) || total <= 0 || total > 10000000) {
      return NextResponse.json({ error: "This order total is not valid." }, { status: 400 });
    }

    const auth = razorpayAuth();
    const response = await fetch("https://api.razorpay.com/v1/orders", {
      method: "POST",
      headers: { Authorization: auth.authorization, "Content-Type": "application/json" },
      body: JSON.stringify({
        amount: Math.round(total * 100), currency: "INR", receipt: "myshop_" + crypto.randomUUID().replaceAll("-", "").slice(0, 24),
        notes: { source: "MyShop online store", item_count: String(items.length) }
      }),
      cache: "no-store"
    });
    const order = await response.json();
    if (!response.ok) {
      console.error("Razorpay order error", order);
      return NextResponse.json({ error: "Unable to start payment. Please try again." }, { status: 502 });
    }
    await put("myshop/online-orders/" + order.id + ".json", JSON.stringify({ orderId: order.id, items, total, createdAt: new Date().toISOString() }), { access: "private", allowOverwrite: false, contentType: "application/json" });
    return NextResponse.json({
      orderId: order.id, amount: order.amount, currency: order.currency,
      keyId: auth.id, items, total
    }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    const message = error instanceof Error && error.message.includes("not configured")
      ? error.message : "Could not create your order. Please try again.";
    return NextResponse.json({ error: message }, { status: 503 });
  }
}