import { NextRequest, NextResponse } from "next/server";
import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import { readProducts } from "@/lib/products";
import { readSales, writeSales, type SaleItem } from "@/lib/sales";
import { get, put } from "@vercel/blob";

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
    const paymentUrl = "https://api.razorpay.com/v1/payments/" + encodeURIComponent(paymentId);
    let paymentResponse = await fetch(paymentUrl, { headers: { Authorization: auth }, cache: "no-store" });
    let payment = await paymentResponse.json();
    if (!paymentResponse.ok || payment.order_id !== orderId) {
      return NextResponse.json({ error: "We could not confirm the payment with Razorpay. Contact support before retrying." }, { status: 409 });
    }
    if (payment.status === "authorized") {
      const captureResponse = await fetch(paymentUrl + "/capture", {
        method: "POST", headers: { Authorization: auth, "Content-Type": "application/json" },
        body: JSON.stringify({ amount: payment.amount, currency: payment.currency }), cache: "no-store"
      });
      if (!captureResponse.ok) return NextResponse.json({ error: "Payment is authorized but could not be captured automatically. Please contact MyShop support with payment ID " + paymentId + "." }, { status: 409 });
      paymentResponse = await fetch(paymentUrl, { headers: { Authorization: auth }, cache: "no-store" });
      payment = await paymentResponse.json();
    }
    if (!paymentResponse.ok || payment.status !== "captured") {
      return NextResponse.json({ error: "Payment is not captured yet. Please contact MyShop support with payment ID " + paymentId + "." }, { status: 409 });
    }

    const orderBlob = await get("myshop/online-orders/" + orderId + ".json", { access: "private" });
    if (!orderBlob || orderBlob.statusCode !== 200) return NextResponse.json({ error: "Order details could not be found. Contact MyShop support with payment ID " + paymentId + "." }, { status: 409 });
    const pendingOrder = JSON.parse(await new Response(orderBlob.stream).text()) as { orderId: string; total: number; items: SaleItem[] };
    if (pendingOrder.orderId !== orderId || !Array.isArray(pendingOrder.items) || !Number.isFinite(pendingOrder.total)) {
      return NextResponse.json({ error: "Stored order details are invalid. Contact MyShop support with payment ID " + paymentId + "." }, { status: 409 });
    }
    const orderResponse = await fetch("https://api.razorpay.com/v1/orders/" + encodeURIComponent(orderId), {
      headers: { Authorization: auth }, cache: "no-store"
    });
    const order = await orderResponse.json();
    if (!orderResponse.ok || !Number.isInteger(order.amount) || order.amount !== payment.amount || order.amount !== Math.round(pendingOrder.total * 100) || order.currency !== "INR") {
      return NextResponse.json({ error: "The payment amount could not be verified." }, { status: 409 });
    }

    const products = await readProducts();
    const items: SaleItem[] = [];
    for (const orderedItem of pendingOrder.items) {
      const product = products.find((p) => p.barcode === orderedItem.barcode);
      if (!product || orderedItem.quantity > product.quantity || product.price !== orderedItem.price) {
        return NextResponse.json({ error: "Payment received, but stock or price needs manual reconciliation. Contact MyShop support with payment ID " + paymentId + "." }, { status: 409 });
      }
      items.push({ barcode: product.barcode, name: product.name, price: product.price, quantity: orderedItem.quantity, lineTotal: Number((product.price * orderedItem.quantity).toFixed(2)) });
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