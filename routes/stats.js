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
// Manager dashboard numbers (Challenge 3: aggregation pipelines)
router.get("/manager", verifyToken, requireRole("manager"), async (req, res) => {
  try {
    const db = await getDb();
    const awaitingCond = {
      $and: [{ $eq: ["$status", "completed"] }, { $eq: ["$paymentStatus", "unpaid"] }],
    };
    const paidCond = { $eq: ["$paymentStatus", "paid"] };

    const [result] = await db
      .collection("bookings")
      .aggregate([
        { $match: { managerId: req.user.id } },
        {
          $facet: {
            totals: [
              {
                $group: {
                  _id: null,
                  totalRequests: { $sum: 1 },
                  confirmed: {
                    $sum: {
                      $cond: [{ $in: ["$status", ["confirmed", "preparation", "in_progress"]] }, 1, 0],
                    },
                  },
                  completed: { $sum: { $cond: [{ $eq: ["$status", "completed"] }, 1, 0] } },
                  awaitingPayment: { $sum: { $cond: [awaitingCond, 1, 0] } },
                  awaitingAmount: { $sum: { $cond: [awaitingCond, "$totalAmount", 0] } },
                  revenue: { $sum: { $cond: [paidCond, "$totalAmount", 0] } },
                  successfulTransactions: { $sum: { $cond: [paidCond, 1, 0] } },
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
          },
        },
      ])
      .toArray();

    const totalPackages = await db
      .collection("packages")
      .countDocuments({ managerId: req.user.id, status: { $ne: "archived" } });

    const t = result.totals[0] || {};
    res.json({
      totalPackages,
      totalRequests: t.totalRequests || 0,
      confirmed: t.confirmed || 0,
      completed: t.completed || 0,
      awaitingPayment: t.awaitingPayment || 0,
      awaitingAmount: t.awaitingAmount || 0,
      revenue: t.revenue || 0,
      successfulTransactions: t.successfulTransactions || 0,
      byStatus: result.byStatus.map((s) => ({ status: s._id, count: s.count })),
      monthlyRevenue: result.monthlyRevenue.map((m) => ({ month: m._id, revenue: m.revenue })),
      popular: result.popular.map((p) => ({ name: p._id, bookings: p.bookings })),
    });
  } catch (err) {
    console.error("manager stats error:", err);
    res.status(500).json({ message: "Failed to load stats" });
  }
});
module.exports = router;