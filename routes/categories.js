const router = require("express").Router();
const { getDb } = require("../db");

router.get("/", async (req, res) => {
  try {
    const db = await getDb();
    const categories = await db
      .collection("categories")
      .find()
      .sort({ name: 1 })
      .toArray();
    res.json(categories);
  } catch (err) {
        console.error("categories error:", err);
    res.status(500).json({ message: "Failed to load categories" });
  }
});

module.exports = router;