const router = require("express").Router();
const { ObjectId } = require("mongodb");
const { getDb } = require("../db");
const { verifyToken, requireRole } = require("../middleware/auth");

router.use(verifyToken, requireRole("admin"));

const ROLES = ["customer", "manager", "admin"];
const clean = (v) => (typeof v === "string" ? v.trim() : "");
const bad = (res, m) => res.status(400).json({ message: m });
const oid = (id) => (ObjectId.isValid(id) ? new ObjectId(id) : null);
const rx = (t) => new RegExp(t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
const isUrl = (v) => /^https?:\/\/\S+$/.test(v);
const fail = (res, err, m) => {
  console.error(m, err);
  res.status(500).json({ message: m });
};

// ---------- Platform statistics (aggregation pipelines) ----------
router.get("/stats", async (req, res) => {
  try {
    const db = await getDb();
    const paid = { $eq: ["$paymentStatus", "paid"] };
    const awaiting = {
      $and: [{ $eq: ["$status", "completed"] }, { $eq: ["$paymentStatus", "unpaid"] }],
    };
    const [b] = await db
      .collection("bookings")
      .aggregate([
        {
          $facet: {
            totals: [
              {
                $group: {
                  _id: null,
                  totalBookings: { $sum: 1 },
                  completed: { $sum: { $cond: [{ $eq: ["$status", "completed"] }, 1, 0] } },
                  revenue: { $sum: { $cond: [paid, "$totalAmount", 0] } },
                  awaitingCount: { $sum: { $cond: [awaiting, 1, 0] } },
                  awaitingAmount: { $sum: { $cond: [awaiting, "$totalAmount", 0] } },
                },
              },
            ],
            byStatus: [{ $group: { _id: "$status", count: { $sum: 1 } } }],
            monthlyRevenue: [
              { $match: { paymentStatus: "paid" } },
              {
                $group: {
                  _id: { $dateToString: { format: "%Y-%m", date: "$paidAt" } },
                  revenue: { $sum: "$totalAmount" },
                },
              },
              { $sort: { _id: 1 } },
            ],
            popular: [
              { $group: { _id: "$packageName", bookings: { $sum: 1 } } },
              { $sort: { bookings: -1 } },
              { $limit: 5 },
            ],
            perManager: [
              { $group: { _id: "$businessName", bookings: { $sum: 1 } } },
              { $sort: { bookings: -1 } },
              { $limit: 8 },
            ],
          },
        },
      ])
      .toArray();

    const [customers, managers, packages] = await Promise.all([
      db.collection("user").countDocuments({ role: "customer" }),
      db.collection("user").countDocuments({ role: "manager" }),
      db.collection("packages").countDocuments({ status: { $ne: "archived" } }),
    ]);
    const t = b.totals[0] || {};
    res.json({
      customers,
      managers,
      packages,
      totalBookings: t.totalBookings || 0,
      completed: t.completed || 0,
      revenue: t.revenue || 0,
      awaitingCount: t.awaitingCount || 0,
      awaitingAmount: t.awaitingAmount || 0,
      byStatus: b.byStatus.map((s) => ({ status: s._id, count: s.count })),
      monthlyRevenue: b.monthlyRevenue.map((m) => ({ month: m._id, revenue: m.revenue })),
      popular: b.popular.map((p) => ({ name: p._id, value: p.bookings })),
      perManager: b.perManager.map((p) => ({ name: p._id || "-", value: p.bookings })),
    });
  } catch (err) {
    fail(res, err, "Failed to load stats");
  }
});

// ---------- Users (managers and customers) ----------
router.get("/users", async (req, res) => {
  try {
    const db = await getDb();
    const role = ROLES.includes(req.query.role) ? req.query.role : "customer";
    const filter = { role };
    const search = clean(req.query.search);
    if (search) filter.$or = [{ name: rx(search) }, { email: rx(search) }];

    const users = await db
      .collection("user")
      .find(filter)
      .project({ name: 1, email: 1, phone: 1, image: 1, role: 1, status: 1, createdAt: 1, businessName: 1 })
      .sort({ createdAt: -1 })
      .limit(200)
      .toArray();

    const ids = users.map((u) => u._id.toString());
    const field = role === "manager" ? "managerId" : "customerId";
    const count = async (coll, f, extra = {}) =>
      Object.fromEntries(
        (
          await db
            .collection(coll)
            .aggregate([
              { $match: { [f]: { $in: ids }, ...extra } },
              { $group: { _id: `$${f}`, n: { $sum: 1 } } },
            ])
            .toArray()
        ).map((r) => [r._id, r.n])
      );
    const bookings = await count("bookings", field);
    const packages =
      role === "manager" ? await count("packages", "managerId", { status: { $ne: "archived" } }) : {};

    res.json(
      users.map((u) => ({
        ...u,
        bookings: bookings[u._id.toString()] || 0,
        packages: packages[u._id.toString()] || 0,
      }))
    );
  } catch (err) {
    fail(res, err, "Failed to load users");
  }
});

router.get("/users/:id", async (req, res) => {
  try {
    const _id = oid(req.params.id);
    if (!_id) return bad(res, "Invalid user id");
    const db = await getDb();
    const user = await db
      .collection("user")
      .findOne(
        { _id },
        { projection: { name: 1, email: 1, phone: 1, image: 1, role: 1, status: 1, createdAt: 1, businessName: 1, businessAddress: 1, businessPhone: 1 } }
      );
    if (!user) return res.status(404).json({ message: "User not found" });
    const id = _id.toString();
    const isManager = user.role === "manager";
    const bookings = await db
      .collection("bookings")
      .find(isManager ? { managerId: id } : { customerId: id })
      .sort({ createdAt: -1 })
      .limit(20)
      .toArray();
    const packages = isManager
      ? await db
          .collection("packages")
          .find({ managerId: id, status: { $ne: "archived" } })
          .project({ name: 1, pricePerPerson: 1, status: 1 })
          .toArray()
      : [];
    res.json({ user, bookings, packages });
  } catch (err) {
    fail(res, err, "Failed to load user");
  }
});

router.patch("/users/:id/role", async (req, res) => {
  try {
    const _id = oid(req.params.id);
    const role = req.body?.role;
    if (!_id) return bad(res, "Invalid user id");
    if (!ROLES.includes(role)) return bad(res, "Invalid role");
    if (_id.toString() === req.user.id) return bad(res, "You cannot change your own role");
    const set = { role, updatedAt: new Date() };
    if (role === "manager") set.status = "active";
    const db = await getDb();
    const r = await db.collection("user").updateOne({ _id }, { $set: set });
    if (!r.matchedCount) return res.status(404).json({ message: "User not found" });
    res.json({ message: "Role updated" });
  } catch (err) {
    fail(res, err, "Failed to update role");
  }
});

router.patch("/users/:id/status", async (req, res) => {
  try {
    const _id = oid(req.params.id);
    const status = req.body?.status;
    if (!_id) return bad(res, "Invalid user id");
    if (!["active", "inactive"].includes(status)) return bad(res, "Invalid status");
    if (_id.toString() === req.user.id) return bad(res, "You cannot deactivate your own account");
    const db = await getDb();
    const r = await db
      .collection("user")
      .updateOne({ _id }, { $set: { status, updatedAt: new Date() } });
    if (!r.matchedCount) return res.status(404).json({ message: "User not found" });
    res.json({ message: "Status updated" });
  } catch (err) {
    fail(res, err, "Failed to update status");
  }
});

// Authorize a registered user as a catering manager
router.post("/managers/authorize", async (req, res) => {
  try {
    const email = clean(req.body?.email).toLowerCase();
    if (!/^\S+@\S+\.\S+$/.test(email)) return bad(res, "Enter a valid email address");
    const db = await getDb();
    const user = await db.collection("user").findOne({ email });
    if (!user) {
      return res
        .status(404)
        .json({ message: "No account with this email. Ask the person to register first." });
    }
    if (user.role === "admin") return bad(res, "This account is an admin");
    await db.collection("user").updateOne(
      { _id: user._id },
      {
        $set: {
          role: "manager",
          status: "active",
          businessName: user.businessName || user.name,
          updatedAt: new Date(),
        },
      }
    );
    res.json({ message: `${user.name} is now a catering manager` });
  } catch (err) {
    fail(res, err, "Failed to authorize manager");
  }
});

// ---------- Packages ----------
router.get("/packages", async (req, res) => {
  try {
    const filter = { status: { $ne: "archived" } };
    const search = clean(req.query.search);
    if (search) filter.name = rx(search);
    if (clean(req.query.category)) filter.category = clean(req.query.category);
    if (["active", "inactive", "hidden"].includes(req.query.status)) filter.status = req.query.status;
    const db = await getDb();
    res.json(await db.collection("packages").find(filter).sort({ createdAt: -1 }).limit(300).toArray());
  } catch (err) {
    fail(res, err, "Failed to load packages");
  }
});

router.patch("/packages/:id", async (req, res) => {
  try {
    const _id = oid(req.params.id);
    if (!_id) return bad(res, "Invalid package id");
    const b = req.body || {};
    const set = {};
    if (b.name !== undefined) {
      const v = clean(b.name);
      if (v.length < 3 || v.length > 100) return bad(res, "Name must be 3 to 100 characters");
      set.name = v;
    }
    if (b.shortDescription !== undefined) {
      const v = clean(b.shortDescription);
      if (v.length < 10 || v.length > 200) return bad(res, "Short description must be 10 to 200 characters");
      set.shortDescription = v;
    }
    if (b.pricePerPerson !== undefined) {
      const v = Number(b.pricePerPerson);
      if (!Number.isInteger(v) || v < 1) return bad(res, "Price must be a whole number of 1 or more");
      set.pricePerPerson = v;
    }
    if (b.minGuests !== undefined) {
      const v = Number(b.minGuests);
      if (!Number.isInteger(v) || v < 1) return bad(res, "Minimum guests must be 1 or more");
      set.minGuests = v;
    }
    if (typeof b.isFeatured === "boolean") set.isFeatured = b.isFeatured;
    if (["active", "hidden"].includes(b.status)) set.status = b.status;
    if (!Object.keys(set).length) return bad(res, "Nothing to update");
    set.updatedAt = new Date();

    const db = await getDb();
    const updated = await db
      .collection("packages")
      .findOneAndUpdate({ _id, status: { $ne: "archived" } }, { $set: set }, { returnDocument: "after" });
    if (!updated) return res.status(404).json({ message: "Package not found" });
    res.json(updated);
  } catch (err) {
    fail(res, err, "Failed to update package");
  }
});

router.delete("/packages/:id", async (req, res) => {
  try {
    const _id = oid(req.params.id);
    if (!_id) return bad(res, "Invalid package id");
    const db = await getDb();
    const pkg = await db.collection("packages").findOne({ _id, status: { $ne: "archived" } });
    if (!pkg) return res.status(404).json({ message: "Package not found" });
    const n = await db.collection("bookings").countDocuments({ packageId: _id.toString() });
    if (n > 0) {
      await db.collection("packages").updateOne({ _id }, { $set: { status: "archived", updatedAt: new Date() } });
      return res.json({ message: "Package removed (archived, booking history kept)" });
    }
    await db.collection("packages").deleteOne({ _id });
    res.json({ message: "Package deleted" });
  } catch (err) {
    fail(res, err, "Failed to delete package");
  }
});

// ---------- Categories ----------
const slugify = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");

function parseCategory(b) {
  const d = { name: clean(b?.name), description: clean(b?.description), image: clean(b?.image) };
  if (d.name.length < 2 || d.name.length > 60) return { error: "Category name must be 2 to 60 characters" };
  if (d.description.length > 200) return { error: "Description is too long" };
  if (d.image && !isUrl(d.image)) return { error: "Image link is not valid" };
  return { d };
}

router.post("/categories", async (req, res) => {
  try {
    const { d, error } = parseCategory(req.body);
    if (error) return bad(res, error);
    const slug = slugify(d.name);
    if (!slug) return bad(res, "Please use letters or numbers in the name");
    const db = await getDb();
    if (await db.collection("categories").findOne({ slug })) {
      return res.status(409).json({ message: "A category with this name already exists" });
    }
    const doc = { ...d, slug, createdAt: new Date() };
    const r = await db.collection("categories").insertOne(doc);
    res.status(201).json({ ...doc, _id: r.insertedId });
  } catch (err) {
    fail(res, err, "Failed to create category");
  }
});

router.put("/categories/:id", async (req, res) => {
  try {
    const _id = oid(req.params.id);
    if (!_id) return bad(res, "Invalid category id");
    const { d, error } = parseCategory(req.body);
    if (error) return bad(res, error);
    const db = await getDb();
    const existing = await db.collection("categories").findOne({ _id });
    if (!existing) return res.status(404).json({ message: "Category not found" });
    await db.collection("categories").updateOne({ _id }, { $set: { ...d, updatedAt: new Date() } });
    if (d.name !== existing.name) {
      await db.collection("packages").updateMany({ category: existing.slug }, { $set: { categoryName: d.name } });
    }
    res.json({ message: "Category updated" });
  } catch (err) {
    fail(res, err, "Failed to update category");
  }
});

router.delete("/categories/:id", async (req, res) => {
  try {
    const _id = oid(req.params.id);
    if (!_id) return bad(res, "Invalid category id");
    const db = await getDb();
    const existing = await db.collection("categories").findOne({ _id });
    if (!existing) return res.status(404).json({ message: "Category not found" });
    const used = await db
      .collection("packages")
      .countDocuments({ category: existing.slug, status: { $ne: "archived" } });
    if (used > 0) {
      return res.status(409).json({ message: `This category is used by ${used} package(s)` });
    }
    await db.collection("categories").deleteOne({ _id });
    res.json({ message: "Category deleted" });
  } catch (err) {
    fail(res, err, "Failed to delete category");
  }
});

// ---------- Bookings ----------
router.get("/bookings", async (req, res) => {
  try {
    const f = {};
    const search = clean(req.query.search);
    if (search) f.customerName = rx(search);
    if (clean(req.query.managerId)) f.managerId = clean(req.query.managerId);
    if (/^\d{4}-\d{2}-\d{2}$/.test(clean(req.query.eventDate))) f.eventDate = clean(req.query.eventDate);
    if (["paid", "unpaid"].includes(req.query.paymentStatus)) f.paymentStatus = req.query.paymentStatus;
    if (clean(req.query.status)) f.status = clean(req.query.status);
    if (req.query.flagged === "true") f.flagged = true;
    const db = await getDb();
    res.json(await db.collection("bookings").find(f).sort({ createdAt: -1 }).limit(300).toArray());
  } catch (err) {
    fail(res, err, "Failed to load bookings");
  }
});

// Flag, unflag or cancel a suspicious / problematic booking
router.patch("/bookings/:id/admin", async (req, res) => {
  try {
    const _id = oid(req.params.id);
    const action = req.body?.action;
    const note = clean(req.body?.note).slice(0, 500);
    if (!_id) return bad(res, "Invalid booking id");
    if (!["flag", "unflag", "cancel"].includes(action)) return bad(res, "Invalid action");

    const now = new Date();
    const filter = { _id };
    let update;
    if (action === "flag") {
      update = { $set: { flagged: true, adminNote: note || "Flagged by admin", updatedAt: now } };
    } else if (action === "unflag") {
      update = { $set: { flagged: false, updatedAt: now } };
    } else {
      filter.status = { $in: ["pending", "confirmed", "preparation", "in_progress"] };
      filter.paymentStatus = "unpaid";
      update = {
        $set: { status: "cancelled", adminNote: note || "Cancelled by admin", updatedAt: now },
        $push: { statusHistory: { status: "cancelled", at: now } },
      };
    }
    const db = await getDb();
    const updated = await db.collection("bookings").findOneAndUpdate(filter, update, { returnDocument: "after" });
    if (!updated) return res.status(409).json({ message: "This action is not possible for this booking" });
    res.json(updated);
  } catch (err) {
    fail(res, err, "Failed to update booking");
  }
});

// ---------- Transactions ----------
router.get("/transactions", async (req, res) => {
  try {
    const db = await getDb();
    const all = await db.collection("payments").find({}).sort({ createdAt: -1 }).limit(500).toArray();

    const mids = [...new Set(all.map((t) => t.managerId))]
      .filter((i) => ObjectId.isValid(i))
      .map((i) => new ObjectId(i));
    const mgrs = mids.length
      ? await db.collection("user").find({ _id: { $in: mids } }).project({ name: 1, businessName: 1 }).toArray()
      : [];
    const names = Object.fromEntries(mgrs.map((m) => [m._id.toString(), m.businessName || m.name]));
    const rows = all.map((t) => ({ ...t, managerName: names[t.managerId] || "-" }));

    const counts = { pending: 0, paid: 0, failed: 0, refunded: 0 };
    let revenue = 0;
    all.forEach((t) => {
      counts[t.status] = (counts[t.status] || 0) + 1;
      if (t.status === "paid") revenue += t.amount;
    });

    const status = req.query.status;
    const awaiting = await db
      .collection("bookings")
      .find({ status: "completed", paymentStatus: "unpaid" })
      .sort({ completedAt: -1 })
      .limit(100)
      .toArray();

    res.json({
      transactions: ["pending", "paid", "failed", "refunded"].includes(status)
        ? rows.filter((t) => t.status === status)
        : rows,
      counts,
      revenue,
      awaiting,
    });
  } catch (err) {
    fail(res, err, "Failed to load transactions");
  }
});

module.exports = router;