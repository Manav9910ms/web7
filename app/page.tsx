"use client";

import { useEffect, useMemo, useState } from "react";

type Product = { barcode: string; name: string; price: number; quantity: number; category: string };
type CartItem = Product & { cartQuantity: number };
type Customer = { name: string; phone: string; email: string; address: string };
declare global {
  interface Window { Razorpay?: new (options: Record<string, unknown>) => { open: () => void }; }
}

function money(value: number) {
  return new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 2 }).format(value);
}

export default function Home() {
  const [products, setProducts] = useState<Product[]>([]);
  const [cart, setCart] = useState<CartItem[]>([]);
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("All");
  const [loading, setLoading] = useState(true);
  const [checkoutOpen, setCheckoutOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [success, setSuccess] = useState(false);
  const [customer, setCustomer] = useState<Customer>({ name: "", phone: "", email: "", address: "" });

  async function loadProducts() {
    setLoading(true);
    try {
      const response = await fetch("/api/products", { cache: "no-store" });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Could not load products.");
      setProducts(data.products || []);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not load products.");
    } finally { setLoading(false); }
  }

  useEffect(() => { void loadProducts(); }, []);

  const categories = useMemo(() => ["All", ...Array.from(new Set(products.map((p) => p.category).filter(Boolean)))], [products]);
  const filtered = useMemo(() => products.filter((p) =>
    (category === "All" || p.category === category) &&
    (p.name.toLowerCase().includes(search.toLowerCase()) || p.category.toLowerCase().includes(search.toLowerCase()))
  ), [products, category, search]);
  const cartTotal = cart.reduce((sum, item) => sum + item.price * item.cartQuantity, 0);
  const cartCount = cart.reduce((sum, item) => sum + item.cartQuantity, 0);

  function addToCart(product: Product) {
    setMessage("");
    setCart((current) => {
      const found = current.find((item) => item.barcode === product.barcode);
      if (found) return current.map((item) => item.barcode === product.barcode
        ? { ...item, cartQuantity: Math.min(item.cartQuantity + 1, product.quantity) } : item);
      return [...current, { ...product, cartQuantity: 1 }];
    });
  }

  function changeQuantity(barcode: string, change: number) {
    setCart((current) => current.flatMap((item) => {
      if (item.barcode !== barcode) return [item];
      const next = item.cartQuantity + change;
      if (next <= 0) return [];
      return [{ ...item, cartQuantity: Math.min(next, item.quantity) }];
    }));
  }

  async function checkout() {
    setMessage("");
    if (!customer.name.trim() || !/^[0-9+() -]{8,20}$/.test(customer.phone) || !customer.address.trim()) {
      setMessage("Enter your name, valid phone number and full delivery address.");
      return;
    }
    if (!cart.length) return;
    setBusy(true);
    try {
      const scriptReady = await new Promise<boolean>((resolve) => {
        if (window.Razorpay) return resolve(true);
        const script = document.createElement("script");
        script.src = "https://checkout.razorpay.com/v1/checkout.js";
        script.onload = () => resolve(true);
        script.onerror = () => resolve(false);
        document.body.appendChild(script);
      });
      if (!scriptReady || !window.Razorpay) throw new Error("Payment window could not load. Check your internet connection.");
      const orderResponse = await fetch("/api/create-order", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ items: cart.map(({ barcode, cartQuantity }) => ({ barcode, quantity: cartQuantity })) })
      });
      const order = await orderResponse.json();
      if (!orderResponse.ok) throw new Error(order.error || "Could not create order.");
      const checkoutOptions: Record<string, unknown> = {
        key: order.keyId, amount: order.amount, currency: order.currency,
        name: "MyShop", description: "Your shopping order", order_id: order.orderId,
        prefill: { name: customer.name, email: customer.email, contact: customer.phone },
        notes: { delivery_address: customer.address },
        theme: { color: "#c9a227" },
        handler: async (payment: { razorpay_payment_id: string; razorpay_order_id: string; razorpay_signature: string }) => {
          try {
            const verifyResponse = await fetch("/api/verify-payment", {
              method: "POST", headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                ...payment, items: cart.map(({ barcode, cartQuantity }) => ({ barcode, quantity: cartQuantity })),
                customer
              })
            });
            const result = await verifyResponse.json();
            if (!verifyResponse.ok) throw new Error(result.error || "Payment verification failed.");
            setSuccess(true); setCart([]); setCheckoutOpen(false);
            setMessage("Payment successful. Your order has been recorded.");
            await loadProducts();
          } catch (error) {
            setMessage(error instanceof Error ? error.message : "Payment verification failed.");
          } finally { setBusy(false); }
        },
        modal: { ondismiss: () => setBusy(false) }
      };
      const razorpay = new window.Razorpay(checkoutOptions);
      razorpay.open();
      setBusy(false);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Checkout failed.");
      setBusy(false);
    }
  }

  return (
    <main>
      <header className="topbar">
        <a className="brand" href="#"><span className="brand-mark">M</span><span>MYSHOP<small>EVERYDAY STORE</small></span></a>
        <nav><a href="#products">Shop</a><a href="#about">About</a></nav>
        <button className="cart-pill" onClick={() => setCheckoutOpen(true)}>Cart <b>{cartCount}</b></button>
      </header>

      <section className="hero">
        <div className="hero-copy"><span className="eyebrow">THE EVERYDAY EDITION</span><h1>Good finds.<br/><em>Better everyday.</em></h1>
          <p>Thoughtfully picked essentials, simple prices, and a smoother way to shop.</p>
          <a className="primary-link" href="#products">Explore products <span>↗</span></a>
        </div>
        <div className="hero-art" aria-label="MyShop shopping collection illustration">
          <div className="art-orbit orbit-one"/><div className="art-orbit orbit-two"/>
          <div className="art-card card-back"><span>MYSHOP</span><b>Everyday<br/>essentials</b><i>01 / 03</i></div>
          <div className="art-card card-front"><span>THE GOOD STUFF</span><div className="art-symbol">✳</div><b>Made for<br/>your routine.</b><i>SHOP THE EDIT</i></div>
          <div className="art-sticker">GOOD<br/>CHOICES<br/>ONLY</div>
        </div>
      </section>

      <section className="benefits"><div><b>01</b><span>Useful everyday products</span></div><div><b>02</b><span>Clear, upfront pricing</span></div><div><b>03</b><span>Secure Razorpay checkout</span></div></section>

      <section className="catalog" id="products">
        <div className="section-heading"><div><span className="eyebrow">THE COLLECTION</span><h2>Shop the essentials<span>.</span></h2></div><span className="product-count">{products.length} PRODUCTS</span></div>
        <div className="filters"><div className="search-wrap"><span>⌕</span><input aria-label="Search products" placeholder="Search products..." value={search} onChange={(e) => setSearch(e.target.value)}/></div>
          <div className="category-list">{categories.map((item) => <button key={item} className={category === item ? "category active" : "category"} onClick={() => setCategory(item)}>{item}</button>)}</div>
        </div>
        {message && <div className={success ? "notice success" : "notice"} role="status">{message}</div>}
        {loading ? <div className="empty-state">Loading the collection…</div> : filtered.length === 0
          ? <div className="empty-state"><span>✳</span><h3>No products found</h3><p>Try another search, or check back soon.</p></div>
          : <div className="product-grid">{filtered.map((product, index) => <article className="product-card" key={product.barcode}>
              <div className={"product-visual visual-" + (index % 4)}><span>{product.category || "MYSHOP PICK"}</span><div className="product-glyph">{["✳","◈","✦","⬡"][index % 4]}</div><small>MYSHOP / {String(index + 1).padStart(2,"0")}</small></div>
              <div className="product-info"><div><h3>{product.name}</h3><p>{product.category || "Everyday essential"}</p></div><strong>{money(product.price)}</strong></div>
              <div className="product-bottom"><span>{product.quantity < 5 ? "Only " + product.quantity + " left" : "In stock"}</span><button onClick={() => addToCart(product)} disabled={cart.some((item) => item.barcode === product.barcode && item.cartQuantity >= product.quantity)}>Add to cart <span>+</span></button></div>
            </article>)}</div>}
      </section>

      <section className="closing" id="about"><span className="eyebrow">A LITTLE LESS COMPLICATED</span><h2>Shopping should<br/><em>feel simple.</em></h2><p>Find what you need. Pay securely. Get on with your day.</p></section>
      <footer><a className="brand footer-brand" href="#"><span className="brand-mark">M</span><span>MYSHOP<small>EVERYDAY STORE</small></span></a><span>© {new Date().getFullYear()} MyShop. All rights reserved.</span><span>Secure payments powered by Razorpay</span></footer>

      {checkoutOpen && <div className="modal-backdrop" role="presentation" onMouseDown={(e) => { if (e.target === e.currentTarget) setCheckoutOpen(false); }}>
        <section className="checkout-modal" role="dialog" aria-modal="true" aria-labelledby="checkout-title">
          <div className="modal-head"><div><span className="eyebrow">YOUR SELECTION</span><h2 id="checkout-title">Your cart</h2></div><button className="close-button" onClick={() => setCheckoutOpen(false)} aria-label="Close">×</button></div>
          {cart.length === 0 ? <div className="empty-cart"><p>Your cart is waiting for something good.</p><button className="dark-button" onClick={() => setCheckoutOpen(false)}>Continue shopping</button></div> : <>
            <div className="cart-lines">{cart.map((item) => <div className="cart-line" key={item.barcode}><div><b>{item.name}</b><small>{money(item.price)} each</small></div><div className="qty-control"><button onClick={() => changeQuantity(item.barcode,-1)}>−</button><span>{item.cartQuantity}</span><button onClick={() => changeQuantity(item.barcode,1)} disabled={item.cartQuantity >= item.quantity}>+</button></div><strong>{money(item.price * item.cartQuantity)}</strong></div>)}</div>
            <div className="cart-total"><span>Total</span><strong>{money(cartTotal)}</strong></div>
            <div className="customer-form"><h3>Delivery details</h3>
              <label>Full name<input value={customer.name} onChange={(e) => setCustomer({...customer,name:e.target.value})} placeholder="Your name" maxLength={100}/></label>
              <div className="form-row"><label>Phone number<input value={customer.phone} onChange={(e) => setCustomer({...customer,phone:e.target.value})} placeholder="10-digit mobile" inputMode="tel" maxLength={20}/></label><label>Email <small>(optional)</small><input value={customer.email} onChange={(e) => setCustomer({...customer,email:e.target.value})} placeholder="you@example.com" type="email" maxLength={150}/></label></div>
              <label>Delivery address<textarea value={customer.address} onChange={(e) => setCustomer({...customer,address:e.target.value})} placeholder="House, street, area, city, PIN code" rows={3} maxLength={500}/></label>
            </div>
            <div className="checkout-foot"><span>Final amount <b>{money(cartTotal)}</b></span><button className="dark-button" onClick={() => void checkout()} disabled={busy}>{busy ? "Please wait…" : "Pay securely ↗"}</button></div>
            <p className="secure-note">Payments are processed securely by Razorpay. Your stock is updated after payment verification.</p>
          </>}
        </section>
      </div>}
    </main>
  );
}