import { NextRequest, NextResponse } from "next/server";
import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import { readProducts } from "@/lib/products";
import { readSales, writeSales, type SaleItem } from "@/lib/sales";
import { put } from "@vercel/blob";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const orderId = typeof body.razorpay_order_id === "string" ? body.razorpay_order_id : "";
    const paymentId = typeof body.razorpay_payment_id === "string" ? body.razorpay_payment_id : "";
    const signature = typeof body.razorpay_signature === "string" ? body.razorpay_signature : "";
    const secret = process.env.RAZORPAY_KEY_SECRET;
    if (!secret || !orderId || !paymentId || !signature) {
      return NextResponse.json({ error: "Payment details are incomplete." }, { status: 400 });
    }

    const expected = createHmac("sha256", secret).update(orderId + "|" + paymentId).digest("hex");
    const suppliedBuffer = Buffer.from(signature, "hex");
    const expectedBuffer = Buffer.from(expected, "hex");
    if (suppliedBuffer.length !== expectedBuffer.length || !timingSafeEqual(suppliedBuffer, expectedBuffer)) {
      return NextResponse.json({ error: "Payment verification failed." }, { status: 400 });
    }

    const customer = {
      name: typeof body.customer?.name === "string" ? body.customer.name.trim().slice(0, 100) : "",
      phone: typeof body.customer?.phone === "string" ? body.customer.phone.trim().slice(0, 20) : "",
      email: typeof body.customer?.email === "string" ? body.customer.email.trim().slice(0, 150) : "",
      address: typeof body.customer?.address === "string" ? body.customer.address.trim().slice(0, 500) : ""
    };
    if (!customer.name || !/^[0-9+() -]{8,20}$/.test(customer.phone) || !customer.address) {
      return NextResponse.json({ error: "Please provide your name, valid phone number and delivery address." }, { status: 400 });
    }

    const sales = await readSales();
    const existing = sales.find((sale) => sale.paymentId === paymentId || sale.orderId === orderId);
    if (existing) return NextResponse.json({ success: true, saleId: existing.id, alreadyRecorded: true });

    const auth = "Basic " + Buffer.from(process.env.RAZORPAY_KEY_ID + ":" + secret).toString("base64");
    const paymentResponse = await fetch("https://api.razorpay.com/v1/payments/" + encodeURIComponent(paymentId), {
      headers: { Authorization: auth }, cache: "no-store"
    });
    const payment = await paymentResponse.json();
    if (!paymentResponse.ok || payment.order_id !== orderId || !["captured", "authorized"].includes(payment.status)) {
      return NextResponse.json({ error: "We could not confirm the payment with Razorpay. Contact support before retrying." }, { status: 409 });
    }

    const products = await readProducts();
    const requested = new Map<string, number>();
    const notes = payment.notes || {};
    const orderResponse = await fetch("https://api.razorpay.com/v1/orders/" + encodeURIComponent(orderId), {
      headers: { Authorization: auth }, cache: "no-store"
    });
    const order = await orderResponse.json();
    if (!orderResponse.ok || !Number.isInteger(order.amount) || order.amount !== payment.amount || order.currency !== "INR") {
      return NextResponse.json({ error: "The payment amount could not be verified." }, { status: 409 });
    }

    const rawItems = Array.isArray(body.items) ? body.items : [];
    for (const entry of rawItems) {
      const barcode = typeof entry?.barcode === "string" ? entry.barcode.trim() : "";
      const quantity = Number(entry?.quantity);
      if (!barcode || !Number.isInteger(quantity) || quantity < 1 || quantity > 100) {
        return NextResponse.json({ error: "Order item details are invalid." }, { status: 400 });
      }
      requested.set(barcode, (requested.get(barcode) ?? 0) + quantity);
    }
    const items: SaleItem[] = [];
    for (const [barcode, quantity] of requested) {
      const product = products.find((p) => p.barcode === barcode);
      if (!product || quantity > product.quantity) {
        return NextResponse.json({ error: "Payment received, but stock needs manual reconciliation. Please contact MyShop support with payment ID " + paymentId + "." }, { status: 409 });
      }
      items.push({ barcode, name: product.name, price: product.price, quantity, lineTotal: Number((product.price * quantity).toFixed(2)) });
    }
    const total = Number(items.reduce((sum, item) => sum + item.lineTotal, 0).toFixed(2));
    if (Math.round(total * 100) !== payment.amount) {
      return NextResponse.json({ error: "Order total did not match the verified payment." }, { status: 409 });
    }

    const sale = {
      id: randomUUID(), items, total, createdAt: new Date().toISOString(),
      paymentId, orderId, channel: "online" as const, customer
    };
    sales.push(sale);
    await writeSales(sales);
    for (const item of items) {
      const product = products.find((p) => p.barcode === item.barcode);
      if (product) product.quantity -= item.quantity;
    }
    await put("myshop/products.json", JSON.stringify(products, null, 2), {
      access: "private", allowOverwrite: true, contentType: "application/json"
    });
    return NextResponse.json({ success: true, saleId: sale.id });
  } catch (error) {
    console.error("Payment verification error", error);
    return NextResponse.json({ error: "Payment may have completed, but order recording failed. Contact MyShop support before paying again." }, { status: 503 });
  }
}