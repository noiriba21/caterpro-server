const router = require("express").Router();
const { getDb } = require("../db");

const clean = (v) => (typeof v === "string" ? v.trim() : "");

router.post("/", async (req, res) => {
  try {
    const body = req.body || {};
    const data = {
      name: clean(body.name),
      email: clean(body.email),
      subject: clean(body.subject),
      message: clean(body.message),
    };

    if (data.name.length < 2) {
      return res.status(400).json({ message: "Please enter your name" });
    }
    if (!/^\S+@\S+\.\S+$/.test(data.email)) {
      return res.status(400).json({ message: "Please enter a valid email address" });
    }
    if (data.message.length < 10) {
      return res.status(400).json({ message: "Message must be at least 10 characters" });
    }
    if (data.name.length > 100 || data.subject.length > 150 || data.message.length > 2000) {
      return res.status(400).json({ message: "Some fields are too long" });
    }

    const db = await getDb();
    await db.collection("contacts").insertOne({ ...data, createdAt: new Date() });
    res.status(201).json({ message: "Message sent" });
  } catch (err) {
    console.error("contact error:", err);
    res.status(500).json({ message: "Failed to send message" });
  }
});

module.exports = router;