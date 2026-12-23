const router = require("express").Router();
const { ObjectId } = require("mongodb");
const Stripe = require("stripe");
const { getDb } = require("../db");
const { verifyToken, requireRole } = require("../middleware/auth");

router.use(verifyToken, requireRole("customer"));
const stripe = () => new Stripe(process.env.STRIPE_SECRET_KEY);

async function findMine(db, id, userId) {
  if (!ObjectId.isValid(id)) return null;
  return db.collection("bookings").findOne({ _id: new ObjectId(id), customerId: userId });
}

// Safe to call more than once
async function markPaid(db, booking, session) {
  const now = new Date();
  const transactionId = session.payment_intent;
  await db.collection("payments").updateOne(
    { stripeSessionId: session.id, status: { $ne: "paid" } },
    { $set: { status: "paid", transactionId, paidAt: now } }
  );
  await db.collection("bookings").updateOne(
    { _id: booking._id, paymentStatus: "unpaid" },
    { $set: { paymentStatus: "paid", transactionId, paidAt: now, updatedAt: now } }
  );
}

router.post("/checkout", async (req, res) => {
  try {
    const db = await getDb();
    const booking = await findMine(db, req.body?.bookingId, req.user.id);
    if (!booking) return res.status(404).json({ message: "Booking not found" });
    if (booking.status !== "completed")
      return res.status(409).json({ message: "You can pay only after the event is completed" });
    if (booking.paymentStatus === "paid")
      return res.status(409).json({ message: "This booking is already paid" });

    const bookingId = booking._id.toString();
    const previous = await db.collection("payments").find({ bookingId }).toArray();
    for (const p of previous.filter((x) => x.status === "pending")) {
      const old = await stripe().checkout.sessions.retrieve(p.stripeSessionId);
      if (old.payment_status === "paid") {
        await markPaid(db, booking, old);
        return res.status(409).json({ message: "Already paid. Please refresh the page." });
      }
      if (old.status === "open") return res.json({ url: old.url });
      await db.collection("payments").updateOne({ _id: p._id }, { $set: { status: "failed" } });
    }

    const session = await stripe().checkout.sessions.create(
      {
        mode: "payment",
        customer_email: booking.customerEmail,
        line_items: [
          {
            quantity: 1,
            price_data: {
              currency: "bdt",
              unit_amount: booking.totalAmount * 100, // amount from the database
              product_data: { name: booking.packageName },
            },
          },
        ],
        metadata: { bookingId },
        success_url: `${process.env.CLIENT_URL}/dashboard/customer/payment-success?session_id={CHECKOUT_SESSION_ID}`,
        cancel_url: `${process.env.CLIENT_URL}/dashboard/customer/bookings/${bookingId}`,
      },
      { idempotencyKey: `checkout-${bookingId}-${previous.length}` }
    );

    await db.collection("payments").updateOne(
      { stripeSessionId: session.id },
      {
        $setOnInsert: {
          stripeSessionId: session.id,
          bookingId,
          customerId: booking.customerId,
          customerName: booking.customerName,
          managerId: booking.managerId,
          packageName: booking.packageName,
          amount: booking.totalAmount,
          method: "card",
          status: "pending",
          createdAt: new Date(),
        },
      },
      { upsert: true }
    );
    res.json({ url: session.url });
  } catch (err) {
    console.error("checkout error:", err.message);
    res.status(500).json({ message: "Could not start payment" });
  }
});

router.post("/verify", async (req, res) => {
  try {
    const session = await stripe().checkout.sessions.retrieve(String(req.body?.sessionId || ""));
    const db = await getDb();
    const booking = await findMine(db, session.metadata?.bookingId, req.user.id);
    if (!booking) return res.status(404).json({ message: "Booking not found" });
    if (session.payment_status !== "paid")
      return res.status(402).json({ message: "Payment is not completed" });
    await markPaid(db, booking, session);
    res.json({ bookingId: booking._id, packageName: booking.packageName, amount: booking.totalAmount });
  } catch (err) {
    console.error("verify error:", err.message);
    res.status(500).json({ message: "Could not verify payment" });
  }
});

router.get("/my", async (req, res) => {
  try {
    const db = await getDb();
    res.json(
      await db.collection("payments").find({ customerId: req.user.id }).sort({ createdAt: -1 }).toArray()
    );
  } catch (err) {
    res.status(500).json({ message: "Failed to load payments" });
  }
});

module.exports = router;