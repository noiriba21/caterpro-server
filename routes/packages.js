const router = require("express").Router();
const { ObjectId } = require("mongodb");
const { getDb } = require("../db");

const escapeRegex = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// GET /api/packages?search=&category=&minPrice=&maxPrice=&sort=&page=&limit=&featured=
router.get("/", async (req, res) => {
  try {
    const db = await getDb();
    const { search, category, minPrice, maxPrice, sort, featured } = req.query;

    const page = Math.max(parseInt(req.query.page) || 1, 1);
    const limit = Math.min(Math.max(parseInt(req.query.limit) || 9, 1), 50);

    const filter = { status: "active" };

    if (search) filter.name = { $regex: escapeRegex(search), $options: "i" };
    if (category) filter.category = category;
    if (featured === "true") filter.isFeatured = true;

    const min = Number(minPrice);
    const max = Number(maxPrice);
    if ((minPrice && !isNaN(min)) || (maxPrice && !isNaN(max))) {
      filter.pricePerPerson = {};
      if (minPrice && !isNaN(min)) filter.pricePerPerson.$gte = min;
      if (maxPrice && !isNaN(max)) filter.pricePerPerson.$lte = max;
    }

    let sortBy = { createdAt: -1 };
    if (sort === "price_asc") sortBy = { pricePerPerson: 1 };
    if (sort === "price_desc") sortBy = { pricePerPerson: -1 };

    const collection = db.collection("packages");
    const total = await collection.countDocuments(filter);
    const packages = await collection
      .find(filter)
      .sort(sortBy)
      .skip((page - 1) * limit)
      .limit(limit)
      .toArray();

    res.json({ packages, total, page, totalPages: Math.ceil(total / limit) });
  } catch (err) {
        console.error("packages error:", err);
    res.status(500).json({ message: "Failed to load packages" });
  }
});

// GET /api/packages/:id
router.get("/:id", async (req, res) => {
  try {
    if (!ObjectId.isValid(req.params.id)) {
      return res.status(400).json({ message: "Invalid package id" });
    }
    const db = await getDb();
    const pkg = await db
      .collection("packages")
      .findOne({ _id: new ObjectId(req.params.id), status: "active" });
    if (!pkg) return res.status(404).json({ message: "Package not found" });
       let manager = null;
    if (ObjectId.isValid(pkg.managerId)) {
      const u = await db
        .collection("user")
        .findOne({ _id: new ObjectId(pkg.managerId) });
      if (u) {
        manager = {
          name: u.name,
          businessName: u.businessName || pkg.businessName,
          businessDescription: u.businessDescription || "",
          businessImage: u.businessImage || u.image || "",
          businessPhone: u.businessPhone || u.phone || "",
          businessAddress: u.businessAddress || "",
        };
      }
    }
    res.json({ ...pkg, manager });
  } catch (err) {
    res.status(500).json({ message: "Failed to load package" });
  }
});

module.exports = router;