const router = require("express").Router();
const { ObjectId } = require("mongodb");
const { getDb } = require("../db");
const { verifyToken, requireRole } = require("../middleware/auth");

const EVENT_TYPES = [
  "Wedding",
  "Corporate Meeting",
  "Birthday Party",
  "Outdoor Event",
  "Family Gathering",
  "Other",
];

const clean = (v) => (typeof v === "string" ? v.trim() : "");
const todayStr = () => new Date().toISOString().slice(0, 10);
const bad = (res, message) => res.status(400).json({ message });

// Create a booking request (customers only)
router.post("/", verifyToken, requireRole("customer"), async (req, res) => {
  try {
    const body = req.body || {};
    const eventType = clean(body.eventType);
    const eventDate = clean(body.eventDate);
    const eventLocation = clean(body.eventLocation);
    const specialInstructions = clean(body.specialInstructions);
    const guests = Number(body.guests);

    if (!ObjectId.isValid(body.packageId)) return bad(res, "Invalid package");
    if (!EVENT_TYPES.includes(eventType)) return bad(res, "Please choose a valid event type");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(eventDate) || isNaN(new Date(eventDate).getTime())) {
      return bad(res, "Please choose a valid event date");
    }
    if (eventDate <= todayStr()) return bad(res, "Event date must be in the future");
    if (eventLocation.length < 5 || eventLocation.length > 200) {
      return bad(res, "Please enter the event location (5 to 200 characters)");
    }
    if (!Number.isInteger(guests) || guests < 1 || guests > 10000) {
      return bad(res, "Please enter a valid number of guests");
    }
    if (specialInstructions.length > 1000) {
      return bad(res, "Special instructions are too long");
    }

    const db = await getDb();
    const pkg = await db
      .collection("packages")
      .findOne({ _id: new ObjectId(body.packageId), status: "active" });
    if (!pkg) return res.status(404).json({ message: "Package not found" });
    if (guests < pkg.minGuests) {
      return bad(res, `This package needs at least ${pkg.minGuests} guests`);
    }

    const now = new Date();
    const booking = {
      customerId: req.user.id,
      customerName: req.user.name,
      customerEmail: req.user.email,
      packageId: pkg._id.toString(),
      packageName: pkg.name,
      managerId: pkg.managerId,
      businessName: pkg.businessName,
      // Snapshot, so later edits or deletion of the package never change this booking
      packageSnapshot: {
        name: pkg.name,
        image: pkg.image,
        category: pkg.category,
        categoryName: pkg.categoryName,
        shortDescription: pkg.shortDescription,
        pricePerPerson: pkg.pricePerPerson,
        minGuests: pkg.minGuests,
        menuItems: pkg.menuItems || [],
      },
      eventType,
      eventDate,
      eventLocation,
      guests,
      specialInstructions,
      pricePerPerson: pkg.pricePerPerson, // taken from the database
      totalAmount: pkg.pricePerPerson * guests, // calculated on the server
      status: "pending",
      paymentStatus: "unpaid",
      statusHistory: [{ status: "pending", at: now }],
      createdAt: now,
      updatedAt: now,
    };

    const result = await db.collection("bookings").insertOne(booking);
    res.status(201).json({ ...booking, _id: result.insertedId });
  } catch (err) {
    console.error("create booking error:", err);
    res.status(500).json({ message: "Failed to create booking" });
  }
});

// My bookings (customer)
router.get("/my", verifyToken, requireRole("customer"), async (req, res) => {
  try {
    const db = await getDb();
    const bookings = await db
      .collection("bookings")
      .find({ customerId: req.user.id })
      .sort({ createdAt: -1 })
      .toArray();
    res.json(bookings);
  } catch (err) {
    console.error("my bookings error:", err);
    res.status(500).json({ message: "Failed to load bookings" });
  }
});

// One booking: only its customer, its manager, or an admin
router.get("/:id", verifyToken, async (req, res) => {
  try {
    if (!ObjectId.isValid(req.params.id)) return bad(res, "Invalid booking id");
    const db = await getDb();
    const booking = await db
      .collection("bookings")
      .findOne({ _id: new ObjectId(req.params.id) });
    if (!booking) return res.status(404).json({ message: "Booking not found" });

    const { role, id } = req.user;
    const allowed =
      role === "admin" ||
      (role === "customer" && booking.customerId === id) ||
      (role === "manager" && booking.managerId === id);
    if (!allowed) {
      return res.status(403).json({ message: "Forbidden: you do not have access to this booking" });
    }
    res.json(booking);
  } catch (err) {
    console.error("booking details error:", err);
    res.status(500).json({ message: "Failed to load booking" });
  }
});

// Cancel a pending booking (its customer only)
router.patch("/:id/cancel", verifyToken, requireRole("customer"), async (req, res) => {
  try {
    if (!ObjectId.isValid(req.params.id)) return bad(res, "Invalid booking id");
    const db = await getDb();
    const now = new Date();
    const updated = await db.collection("bookings").findOneAndUpdate(
      { _id: new ObjectId(req.params.id), customerId: req.user.id, status: "pending" },
      {
        $set: { status: "cancelled", updatedAt: now },
        $push: { statusHistory: { status: "cancelled", at: now } },
      },
      { returnDocument: "after" }
    );
    if (!updated) {
      return res.status(409).json({ message: "This booking can no longer be cancelled" });
    }
    res.json(updated);
  } catch (err) {
    console.error("cancel booking error:", err);
    res.status(500).json({ message: "Failed to cancel booking" });
  }
});

module.exports = router;