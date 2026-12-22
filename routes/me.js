const router = require("express").Router();
const { verifyToken, requireRole } = require("../middleware/auth");

// Any logged-in user
router.get("/", verifyToken, (req, res) => res.json(req.user));

// Admin only
router.get("/admin-check", verifyToken, requireRole("admin"), (req, res) =>
  res.json({ message: "Hello admin, access granted" })
);

module.exports = router;