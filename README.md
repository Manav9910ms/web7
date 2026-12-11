# MyShop Storefront

Public online store for the MyShop inventory app.

## Shared product and sales data
This storefront reads the same private Vercel Blob object as the MyShop admin app:
- `myshop/products.json`
- `myshop/sales.json`

Connect the same Blob store to this Vercel project and add its `BLOB_READ_WRITE_TOKEN` as a server-only environment variable. Never use a `NEXT_PUBLIC_` prefix for secrets.

## Razorpay setup
Add these Vercel environment variables:
- `RAZORPAY_KEY_ID`
- `RAZORPAY_KEY_SECRET`

Use Razorpay test keys first. The server creates orders from current Blob prices, verifies the checkout signature, fetches the payment and order from Razorpay, checks the amount, then records the online sale and deducts stock. Switch to live keys only after a complete test purchase and delivery workflow check.

## Local development
```bash
npm install
cp .env.example .env.local
npm run dev
```

## Important
The storefront does not use a separate product database. Changes to stock and price in the MyShop admin catalogue are reflected here on refresh. Delivery charges are currently zero; add a shipping policy and charge calculation before launch if delivery is not free.
