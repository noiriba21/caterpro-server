const router = require("express").Router();
const { ObjectId } = require("mongodb");
const { getDb } = require("../db");
const { verifyToken, requireRole } = require("../middleware/auth");

// Every route in this file is for logged-in managers only
router.use(verifyToken, requireRole("manager"));

const FOOD_CATEGORIES = ["Appetizer", "Main Course", "Dessert", "Beverage"];
const clean = (v) => (typeof v === "string" ? v.trim() : "");
const isUrl = (v) => /^https?:\/\/\S+$/.test(v);
const bad = (res, message) => res.status(400).json({ message });

async function parsePackage(body, db) {
  const b = body || {};
  const data = {
    name: clean(b.name),
    shortDescription: clean(b.shortDescription),
    description: clean(b.description),
    category: clean(b.category),
    image: clean(b.image),
    additionalInfo: clean(b.additionalInfo),
    pricePerPerson: Number(b.pricePerPerson),
    minGuests: Number(b.minGuests),
  };

  if (data.name.length < 3 || data.name.length > 100)
    return { error: "Package name must be 3 to 100 characters" };
  if (data.shortDescription.length < 10 || data.shortDescription.length > 200)
    return { error: "Short description must be 10 to 200 characters" };
  if (data.description.length < 20 || data.description.length > 3000)
    return { error: "Description must be 20 to 3000 characters" };
  if (!isUrl(data.image)) return { error: "Please provide a valid package image link" };
  if (!Number.isInteger(data.pricePerPerson) || data.pricePerPerson < 1 || data.pricePerPerson > 1000000)
    return { error: "Price per person must be a whole number of at least 1" };
  if (!Number.isInteger(data.minGuests) || data.minGuests < 1 || data.minGuests > 10000)
    return { error: "Minimum guests must be a whole number of at least 1" };
  if (data.additionalInfo.length > 1000)
    return { error: "Additional information is too long" };

  const category = await db.collection("categories").findOne({ slug: data.category });
  if (!category) return { error: "Please choose a valid category" };
  data.categoryName = category.name;

  const items = Array.isArray(b.menuItems) ? b.menuItems : [];
  if (items.length < 1) return { error: "Add at least one menu item" };
  if (items.length > 50) return { error: "A package can have at most 50 menu items" };

  const menuItems = [];
  for (const it of items) {
    const rawId = clean(it?.id);
    const item = {
      id: /^[\w-]{1,40}$/.test(rawId) ? rawId : new ObjectId().toString(),
      name: clean(it?.name),
      description: clean(it?.description),
      category: clean(it?.category),
      image: clean(it?.image),
    };
    if (item.name.length < 2 || item.name.length > 100)
      return { error: "Each menu item needs a name (2 to 100 characters)" };
    if (item.description.length > 200)
      return { error: "Menu item descriptions can be at most 200 characters" };
    if (!FOOD_CATEGORIES.includes(item.category))
      return { error: "Each menu item needs a valid food category" };
    if (item.image && !isUrl(item.image))
      return { error: "A menu item image link is not valid" };
    menuItems.push(item);
  }
  data.menuItems = menuItems;

  return { data };
}

// List my packages
router.get("/", async (req, res) => {
  try {
    const db = await getDb();
    const packages = await db
      .collection("packages")
      .find({ managerId: req.user.id, status: { $ne: "archived" } })
      .sort({ createdAt: -1 })
      .toArray();

    const counts = await db
      .collection("bookings")
      .aggregate([
        { $match: { managerId: req.user.id } },
        { $group: { _id: "$packageId", count: { $sum: 1 } } },
      ])
      .toArray();
    const countMap = Object.fromEntries(counts.map((c) => [c._id, c.count]));

    res.json(packages.map((p) => ({ ...p, bookingCount: countMap[p._id.toString()] || 0 })));
  } catch (err) {
    console.error("manager packages error:", err);
    res.status(500).json({ message: "Failed to load packages" });
  }
});

// Create
router.post("/", async (req, res) => {
  try {
    const db = await getDb();
    const parsed = await parsePackage(req.body, db);
    if (parsed.error) return bad(res, parsed.error);

    const me = await db.collection("user").findOne({ email: req.user.email });
    const now = new Date();
    const pkg = {
      ...parsed.data,
      managerId: req.user.id,
      businessName: me?.businessName || req.user.name,
      status: "active",
      isFeatured: false,
      createdAt: now,
      updatedAt: now,
    };
    const result = await db.collection("packages").insertOne(pkg);
    res.status(201).json({ ...pkg, _id: result.insertedId });
  } catch (err) {
    console.error("create package error:", err);
    res.status(500).json({ message: "Failed to create package" });
  }
});

// Read one of my packages
router.get("/:id", async (req, res) => {
  try {
    if (!ObjectId.isValid(req.params.id)) return bad(res, "Invalid package id");
    const db = await getDb();
    const pkg = await db.collection("packages").findOne({
      _id: new ObjectId(req.params.id),
      managerId: req.user.id,
      status: { $ne: "archived" },
    });
    if (!pkg) return res.status(404).json({ message: "Package not found" });
    res.json(pkg);
  } catch (err) {
    console.error("get package error:", err);
    res.status(500).json({ message: "Failed to load package" });
  }
});

// Update
router.put("/:id", async (req, res) => {
  try {
    if (!ObjectId.isValid(req.params.id)) return bad(res, "Invalid package id");
    const db = await getDb();
    const existing = await db.collection("packages").findOne({
      _id: new ObjectId(req.params.id),
      managerId: req.user.id,
      status: { $ne: "archived" },
    });
    if (!existing) return res.status(404).json({ message: "Package not found" });

    const parsed = await parsePackage(req.body, db);
    if (parsed.error) return bad(res, parsed.error);

    const update = { ...parsed.data, updatedAt: new Date() };
    // A manager can switch Active / Unavailable, but not undo an admin's "hidden"
    const wanted = clean(req.body?.status);
    if (["active", "inactive"].includes(wanted) && existing.status !== "hidden") {
      update.status = wanted;
    }

    await db.collection("packages").updateOne({ _id: existing._id }, { $set: update });
    const pkg = await db.collection("packages").findOne({ _id: existing._id });
    res.json(pkg);
  } catch (err) {
    console.error("update package error:", err);
    res.status(500).json({ message: "Failed to update package" });
  }
});

// Delete (archive if it has booking history)
router.delete("/:id", async (req, res) => {
  try {
    if (!ObjectId.isValid(req.params.id)) return bad(res, "Invalid package id");
    const db = await getDb();
    const existing = await db.collection("packages").findOne({
      _id: new ObjectId(req.params.id),
      managerId: req.user.id,
      status: { $ne: "archived" },
    });
    if (!existing) return res.status(404).json({ message: "Package not found" });

    const bookingCount = await db
      .collection("bookings")
      .countDocuments({ packageId: existing._id.toString() });

    if (bookingCount > 0) {
      await db
        .collection("packages")
        .updateOne({ _id: existing._id }, { $set: { status: "archived", updatedAt: new Date() } });
      return res.json({
        archived: true,
        message: "Package removed. It was archived because it has booking history.",
      });
    }

    await db.collection("packages").deleteOne({ _id: existing._id });
    res.json({ archived: false, message: "Package deleted" });
  } catch (err) {
    console.error("delete package error:", err);
    res.status(500).json({ message: "Failed to delete package" });
  }
});

module.exports = router;