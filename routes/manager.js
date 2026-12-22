const router = require("express").Router();
const { ObjectId } = require("mongodb");
const { getDb } = require("../db");
const { verifyToken, requireRole } = require("../middleware/auth");

router.use(verifyToken, requireRole("manager"));

const clean = (v) => (typeof v === "string" ? v.trim() : "");
const isUrl = (v) => /^https?:\/\/\S+$/.test(v);
const BD_PHONE = /^(\+?88)?01[3-9]\d{8}$/;
const bad = (res, message) => res.status(400).json({ message });

// Booking requests (all) or confirmed events (?group=events)
router.get("/bookings", async (req, res) => {
  try {
    const db = await getDb();
    const filter = { managerId: req.user.id };
    if (req.query.group === "events") {
      filter.status = { $in: ["confirmed", "preparation", "in_progress", "completed"] };
    }
    const bookings = await db
      .collection("bookings")
      .find(filter)
      .sort({ createdAt: -1 })
      .toArray();

    const ids = [...new Set(bookings.map((b) => b.customerId))]
      .filter((id) => ObjectId.isValid(id))
      .map((id) => new ObjectId(id));
    const users = ids.length
      ? await db.collection("user").find({ _id: { $in: ids } }).project({ phone: 1 }).toArray()
      : [];
    const phoneMap = Object.fromEntries(users.map((u) => [u._id.toString(), u.phone || ""]));

    res.json(bookings.map((b) => ({ ...b, customerPhone: phoneMap[b.customerId] || "" })));
  } catch (err) {
    console.error("manager bookings error:", err);
    res.status(500).json({ message: "Failed to load bookings" });
  }
});

// Accept or reject a pending request
router.patch("/bookings/:id/decision", async (req, res) => {
  try {
    if (!ObjectId.isValid(req.params.id)) return bad(res, "Invalid booking id");
    const action = req.body?.action;
    if (!["accept", "reject"].includes(action)) return bad(res, "Invalid action");

    const next = action === "accept" ? "confirmed" : "rejected";
    const now = new Date();
    const db = await getDb();
    const updated = await db.collection("bookings").findOneAndUpdate(
      { _id: new ObjectId(req.params.id), managerId: req.user.id, status: "pending" },
      {
        $set: { status: next, updatedAt: now },
        $push: { statusHistory: { status: next, at: now } },
      },
      { returnDocument: "after" }
    );
    if (!updated) {
      return res.status(409).json({ message: "This request was already handled or not found" });
    }
    res.json(updated);
  } catch (err) {
    console.error("decision error:", err);
    res.status(500).json({ message: "Failed to update booking" });
  }
});

// Move an event forward: confirmed -> preparation -> in_progress -> completed
const REQUIRED_PREVIOUS = {
  preparation: "confirmed",
  in_progress: "preparation",
  completed: "in_progress",
};

router.patch("/bookings/:id/status", async (req, res) => {
  try {
    if (!ObjectId.isValid(req.params.id)) return bad(res, "Invalid booking id");
    const target = req.body?.status;
    const previous = REQUIRED_PREVIOUS[target];
    if (!previous) return bad(res, "Invalid status");

    const now = new Date();
    const set = { status: target, updatedAt: now };
    if (target === "completed") set.completedAt = now;

    const db = await getDb();
    const updated = await db.collection("bookings").findOneAndUpdate(
      { _id: new ObjectId(req.params.id), managerId: req.user.id, status: previous },
      { $set: set, $push: { statusHistory: { status: target, at: now } } },
      { returnDocument: "after" }
    );
    if (!updated) {
      return res.status(409).json({ message: "This booking is not at the right stage for that update" });
    }
    res.json(updated);
  } catch (err) {
    console.error("status error:", err);
    res.status(500).json({ message: "Failed to update event status" });
  }
});

// Payments related to my bookings
router.get("/payments", async (req, res) => {
  try {
    const db = await getDb();
    const transactions = await db
      .collection("payments")
      .find({ managerId: req.user.id })
      .sort({ createdAt: -1 })
      .toArray();
    const awaiting = await db
      .collection("bookings")
      .find({ managerId: req.user.id, status: "completed", paymentStatus: "unpaid" })
      .sort({ completedAt: -1 })
      .toArray();

    const paid = transactions.filter((t) => t.status === "paid");
    res.json({
      transactions,
      awaiting,
      totals: {
        received: paid.reduce((sum, t) => sum + t.amount, 0),
        successful: paid.length,
        pending: awaiting.reduce((sum, b) => sum + b.totalAmount, 0),
        awaitingCount: awaiting.length,
      },
    });
  } catch (err) {
    console.error("manager payments error:", err);
    res.status(500).json({ message: "Failed to load payments" });
  }
});

// Profile
router.get("/profile", async (req, res) => {
  try {
    const db = await getDb();
    const u = await db.collection("user").findOne({ email: req.user.email });
    res.json({
      name: u?.name || "",
      email: u?.email || "",
      phone: u?.phone || "",
      image: u?.image || "",
      businessName: u?.businessName || "",
      businessDescription: u?.businessDescription || "",
      businessPhone: u?.businessPhone || "",
      businessAddress: u?.businessAddress || "",
      businessImage: u?.businessImage || "",
    });
  } catch (err) {
    res.status(500).json({ message: "Failed to load profile" });
  }
});

router.put("/profile", async (req, res) => {
  try {
    const b = req.body || {};
    const d = {
      name: clean(b.name),
      phone: clean(b.phone),
      image: clean(b.image),
      businessName: clean(b.businessName),
      businessDescription: clean(b.businessDescription),
      businessPhone: clean(b.businessPhone),
      businessAddress: clean(b.businessAddress),
      businessImage: clean(b.businessImage),
    };

    if (d.name.length < 2 || d.name.length > 100) return bad(res, "Name must be 2 to 100 characters");
    if (d.phone && !BD_PHONE.test(d.phone)) return bad(res, "Enter a valid personal phone number");
    if (d.image && !isUrl(d.image)) return bad(res, "Profile image link is not valid");
    if (d.businessName.length < 2 || d.businessName.length > 100)
      return bad(res, "Business name must be 2 to 100 characters");
    if (d.businessDescription.length > 1000) return bad(res, "Business description is too long");
    if (d.businessPhone && !BD_PHONE.test(d.businessPhone))
      return bad(res, "Enter a valid business contact number");
    if (d.businessAddress.length > 200) return bad(res, "Business address is too long");
    if (d.businessImage && !isUrl(d.businessImage)) return bad(res, "Business image link is not valid");

    const db = await getDb();
    await db.collection("user").updateOne(
      { email: req.user.email },
      { $set: { ...d, image: d.image || null, updatedAt: new Date() } }
    );
    // Keep the business name shown on my packages up to date
    await db
      .collection("packages")
      .updateMany({ managerId: req.user.id }, { $set: { businessName: d.businessName } });

    res.json({ message: "Profile updated" });
  } catch (err) {
    console.error("manager profile error:", err);
    res.status(500).json({ message: "Failed to update profile" });
  }
});

module.exports = router;