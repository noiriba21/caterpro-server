const router = require("express").Router();
const { getDb } = require("../db");
const { verifyToken, requireRole } = require("../middleware/auth");

// Customer dashboard numbers, calculated with an aggregation pipeline
router.get("/customer", verifyToken, requireRole("customer"), async (req, res) => {
  try {
    const db = await getDb();
    const [result] = await db
      .collection("bookings")
      .aggregate([
        { $match: { customerId: req.user.id } },
        {
          $facet: {
            totals: [
              {
                $group: {
                  _id: null,
                  total: { $sum: 1 },
                  pending: { $sum: { $cond: [{ $eq: ["$status", "pending"] }, 1, 0] } },
                  confirmed: {
                    $sum: {
                      $cond: [{ $in: ["$status", ["confirmed", "preparation", "in_progress"]] }, 1, 0],
                    },
                  },
                  completed: { $sum: { $cond: [{ $eq: ["$status", "completed"] }, 1, 0] } },
                  awaitingPayment: {
                    $sum: {
                      $cond: [
                        { $and: [{ $eq: ["$status", "completed"] }, { $eq: ["$paymentStatus", "unpaid"] }] },
                        1,
                        0,
                      ],
                    },
                  },
                  totalPaid: {
                    $sum: { $cond: [{ $eq: ["$paymentStatus", "paid"] }, "$totalAmount", 0] },
                  },
                },
              },
            ],
            byStatus: [{ $group: { _id: "$status", count: { $sum: 1 } } }],
          },
        },
      ])
      .toArray();

    const t = result.totals[0] || {};
    res.json({
      total: t.total || 0,
      pending: t.pending || 0,
      confirmed: t.confirmed || 0,
      completed: t.completed || 0,
      awaitingPayment: t.awaitingPayment || 0,
      totalPaid: t.totalPaid || 0,
      byStatus: result.byStatus.map((s) => ({ status: s._id, count: s.count })),
    });
  } catch (err) {
    console.error("customer stats error:", err);
    res.status(500).json({ message: "Failed to load stats" });
  }
});

module.exports = router;