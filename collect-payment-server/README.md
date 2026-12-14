# Collect Payment (auto-confirming)

Customer scans the QR, pays, and the app moves to "Payment successful" by itself.

## Try it now (demo mode, no account needed)
    npm install
    npm start
Open http://localhost:3000. Make a payment, then tap "Demo: simulate customer payment".

## Real payments (Razorpay)
1. Create a Razorpay account and finish KYC. Ask Razorpay support to enable UPI QR Codes
   (their docs list it as an on-request feature).
2. Dashboard > API Keys: copy the Key Id and Key Secret.
3. Deploy this folder to a host with HTTPS (Render, Railway, Fly.io...). Set environment variables:
       RAZORPAY_KEY_ID=...
       RAZORPAY_KEY_SECRET=...
       RAZORPAY_WEBHOOK_SECRET=...   (any long random string you choose)
   Start command: npm start
4. Dashboard > Account & Settings > Webhooks > add
       URL:    https://YOUR-HOST/api/webhook/razorpay
       Secret: the same RAZORPAY_WEBHOOK_SECRET
       Event:  qr_code.credited
5. Open https://YOUR-HOST on the phone and use "Install app" / "Add to Home screen".
Test with Razorpay test-mode keys first.

## How it works
- Generate QR -> server creates a single-use, fixed-amount UPI QR at Razorpay (valid 15 minutes).
- Customer pays -> Razorpay calls /api/webhook/razorpay (signature verified, amount checked).
- The app polls /api/payments/:id every 2 seconds and shows the success screen when it flips to "paid".

## Important
- Money settles to the Razorpay account that owns the keys, NOT to the UPI ID saved in the app.
  In live mode the saved UPI ID/name is just a label. Each rider needs a Razorpay account
  (or a platform setup such as Razorpay Route).
- Payment records are kept in server memory (24h). Restarting the server clears them.
  Use a database if you need history.
