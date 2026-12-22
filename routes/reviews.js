const router = require("express").Router();
const { getDb } = require("../db");

router.get("/", async (req, res) => {
  try {
    const db = await getDb();
    const limit = Math.min(parseInt(req.query.limit) || 6, 20);
    const reviews = await db
      .collection("reviews")
      .find()
      .sort({ createdAt: -1 })
      .limit(limit)
      .toArray();
    res.json(reviews);
  } catch (err) {
    console.error("reviews error:", err);
    res.status(500).json({ message: "Failed to load reviews" });
  }
});

module.exports = router;