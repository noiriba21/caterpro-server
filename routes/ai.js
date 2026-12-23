const router = require("express").Router();
const { getDb } = require("../db");

const MODEL = process.env.GEMINI_MODEL || "gemini-flash-latest";

// Simple limit so nobody can burn the AI quota
const hits = new Map();
function limited(ip) {
  const now = Date.now();
  const list = (hits.get(ip) || []).filter((t) => now - t < 10 * 60 * 1000);
  list.push(now);
  hits.set(ip, list);
  return list.length > 25;
}

const HOW_IT_WORKS = `
PLATFORM FACTS (use these to answer questions about booking and payment):
- Customers browse packages, choose one and send a booking request with event type, date, location, guest count and special instructions.
- Each package has a FIXED price per person and a minimum guest count. The total is price x guests, calculated by the server. There is no negotiation and no quotation.
- The catering manager accepts or rejects the request. Accepted bookings become Confirmed. No payment is needed at that stage.
- Event progress: Confirmed, Preparation, In Progress, Completed.
- After the manager marks the event Completed, the customer pays the FULL amount once, online by card (Stripe). There is no advance or partial payment.
- Customers can cancel a booking while it is still Pending. They can track everything in their dashboard and see payment history.
- The event date must be in the future.
`;

router.post("/chat", async (req, res) => {
  try {
    if (!process.env.GEMINI_API_KEY) {
      return res.status(503).json({ message: "The assistant is not configured yet" });
    }
    const ip = (req.headers["x-forwarded-for"] || "").split(",")[0].trim() || req.ip;
    if (limited(ip)) {
      return res.status(429).json({ message: "Too many messages. Please wait a few minutes." });
    }

    const raw = Array.isArray(req.body?.messages) ? req.body.messages : [];
    const messages = raw
      .slice(-10)
      .map((m) => ({
        role: m?.role === "assistant" ? "model" : "user",
        text: String(m?.content || "").slice(0, 1000),
      }))
      .filter((m) => m.text.trim());
    while (messages.length && messages[0].role === "model") messages.shift();
    if (!messages.length || messages[messages.length - 1].role !== "user") {
      return res.status(400).json({ message: "Please send a message" });
    }

    // Real package data from the database
    const db = await getDb();
    const packages = await db
      .collection("packages")
      .find({ status: "active" })
      .project({
        name: 1,
        categoryName: 1,
        pricePerPerson: 1,
        minGuests: 1,
        shortDescription: 1,
        businessName: 1,
        "menuItems.name": 1,
        "menuItems.category": 1,
      })
      .limit(60)
      .toArray();
    const catalog = packages.map((p) => ({
      id: p._id.toString(),
      name: p.name,
      category: p.categoryName,
      pricePerPersonBDT: p.pricePerPerson,
      minGuests: p.minGuests,
      partner: p.businessName,
      about: p.shortDescription,
      menu: (p.menuItems || []).map((m) => `${m.name} (${m.category})`),
    }));

    const system = `You are CaterPro Assistant, a friendly helper on CaterPro, a catering booking platform in Bangladesh.
Help customers choose a suitable catering package for their event and answer questions about booking and payment.

STRICT RULES:
- Recommend packages ONLY from the CATALOG below. Never invent packages, prices, menu items or availability.
- Prices are in BDT (use the symbol ৳). Total = pricePerPersonBDT x guests. Always check the minimum guest count and the customer's budget (budget divided by guests = budget per person).
- When you recommend a package, write its name as a link in exactly this form: [Package Name](/packages/ID) using the id from the catalog. Show the total cost.
- Suggest menu combinations only from that package's menu list.
- If nothing fits, say so honestly and suggest the closest option or ask a short follow-up question.
- Keep answers short, warm and clear. Use plain text with simple lines. Reply in the same language the customer writes in (English or Bangla).
- If asked about something unrelated to catering or CaterPro, politely steer back.
${HOW_IT_WORKS}
CATALOG (JSON):
${JSON.stringify(catalog)}`;

    const resp = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": process.env.GEMINI_API_KEY,
        },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: system }] },
          contents: messages.map((m) => ({ role: m.role, parts: [{ text: m.text }] })),
          generationConfig: { maxOutputTokens: 1500 },
        }),
      }
    );
    const data = await resp.json().catch(() => ({}));

    if (!resp.ok) {
      console.error("gemini error:", resp.status, JSON.stringify(data).slice(0, 400));
      return res.status(resp.status === 429 ? 429 : 502).json({
        message:
          resp.status === 429
            ? "The assistant is busy right now. Please try again in a minute."
            : "The assistant is unavailable right now. Please try again later.",
      });
    }

    const reply = (data.candidates?.[0]?.content?.parts || [])
      .map((p) => p.text || "")
      .join("")
      .trim();
    if (!reply) {
      return res.status(502).json({ message: "The assistant could not answer. Please rephrase your question." });
    }
    res.json({ reply });
  } catch (err) {
    console.error("ai chat error:", err);
    res.status(500).json({ message: "Something went wrong. Please try again." });
  }
});

module.exports = router;