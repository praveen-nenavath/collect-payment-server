// Collect Payment server: creates payments, receives the gateway webhook, reports status.
// MOCK mode (no keys set): fake QR + a "simulate customer payment" button, for demos.
// LIVE mode: set the three RAZORPAY_* variables; payments are confirmed by Razorpay's webhook.
const express = require("express");
const crypto = require("crypto");
const path = require("path");

const PORT = process.env.PORT || 3000;
const KEY_ID = process.env.RAZORPAY_KEY_ID;
const KEY_SECRET = process.env.RAZORPAY_KEY_SECRET;
const WH_SECRET = process.env.RAZORPAY_WEBHOOK_SECRET;
const MOCK = !(KEY_ID && KEY_SECRET);

const payments = new Map(); // our id -> payment record
const byQr = new Map();     // Razorpay qr id -> our id
const app = express();

// Webhook first: it needs the RAW body to verify the signature.
app.post("/api/webhook/razorpay", express.raw({ type: "*/*", limit: "1mb" }), (req, res) => {
  if (!WH_SECRET) return res.status(503).end();
  const sig = req.get("X-Razorpay-Signature") || "";
  const expected = crypto.createHmac("sha256", WH_SECRET).update(req.body).digest("hex");
  const ok = sig.length === expected.length &&
    crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected));
  if (!ok) return res.status(400).end();

  let ev;
  try { ev = JSON.parse(req.body.toString("utf8")); } catch { return res.status(400).end(); }
  if (ev.event === "qr_code.credited") {
    const qrId = ev.payload?.qr_code?.entity?.id;
    const pay = ev.payload?.payment?.entity;
    const p = payments.get(byQr.get(qrId));
    if (p && pay && pay.amount === p.paise && p.status !== "paid") {
      p.status = "paid"; p.paidAt = Date.now(); p.gatewayPaymentId = pay.id;
    }
  }
  res.status(200).end();
});

app.use(express.json({ limit: "10kb" }));

app.post("/api/payments", async (req, res) => {
  const { upi, name, note } = req.body || {};
  const amount = Math.round(Number(req.body?.amount) * 100) / 100;
  if (!(amount >= 1 && amount <= 100000)) return res.status(400).json({ error: "Amount must be between 1 and 100000." });
  const id = crypto.randomBytes(8).toString("hex");
  const p = { id, amount, paise: Math.round(amount * 100), status: "pending", createdAt: Date.now() };
  try {
    if (MOCK) {
      let url = "upi://pay?pa=" + encodeURIComponent(upi || "demo@upi") + "&pn=" + encodeURIComponent(name || "Demo") +
        "&am=" + amount.toFixed(2) + "&cu=INR";
      if (note) url += "&tn=" + encodeURIComponent(String(note).slice(0, 80));
      payments.set(id, p);
      return res.json({ id, mode: "mock", upiLink: url });
    }
    const r = await fetch("https://api.razorpay.com/v1/payments/qr_codes", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Basic " + Buffer.from(KEY_ID + ":" + KEY_SECRET).toString("base64"),
      },
      body: JSON.stringify({
        type: "upi_qr", name: "Collect Payment", usage: "single_use", fixed_amount: true,
        payment_amount: p.paise, description: String(note || "Payment").slice(0, 100),
        close_by: Math.floor(Date.now() / 1000) + 15 * 60, notes: { local_id: id },
      }),
    });
    const d = await r.json();
    if (!r.ok) throw new Error(d?.error?.description || "Gateway error");
    p.qrId = d.id; payments.set(id, p); byQr.set(d.id, id);
    res.json({ id, mode: "live", imageUrl: d.image_url });
  } catch (e) {
    res.status(502).json({ error: e.message });
  }
});

app.get("/api/payments/:id", (req, res) => {
  const p = payments.get(req.params.id);
  if (!p) return res.status(404).json({ error: "Not found" });
  res.json({ id: p.id, status: p.status, amount: p.amount, paidAt: p.paidAt || null });
});

if (MOCK) {
  app.post("/api/mock/pay/:id", (req, res) => {
    const p = payments.get(req.params.id);
    if (!p) return res.status(404).json({ error: "Not found" });
    p.status = "paid"; p.paidAt = Date.now();
    res.json({ ok: true });
  });
}

app.use(express.static(path.join(__dirname, "public")));

setInterval(() => { // drop records older than 24h
  const cutoff = Date.now() - 24 * 3600 * 1000;
  for (const [id, p] of payments) if (p.createdAt < cutoff) { payments.delete(id); if (p.qrId) byQr.delete(p.qrId); }
}, 3600 * 1000).unref();

if (require.main === module) {
  app.listen(PORT, () => console.log(`Collect Payment on http://localhost:${PORT} (${MOCK ? "MOCK demo mode" : "LIVE Razorpay mode"})`));
}
module.exports = app;
