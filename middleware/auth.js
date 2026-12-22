const { getDb } = require("../db");

let jose;
let JWKS;

// jose is loaded lazily so it works with both CommonJS and ESM builds
async function getJose() {
  if (!jose) {
    jose = await import("jose");
    JWKS = jose.createRemoteJWKSet(
      new URL(`${process.env.CLIENT_URL}/api/auth/jwks`)
    );
  }
  return { jose, JWKS };
}

async function verifyToken(req, res, next) {
  try {
    const header = req.headers.authorization || "";
    const token = header.startsWith("Bearer ") ? header.slice(7) : null;
    if (!token) {
      return res.status(401).json({ message: "Unauthorized: token missing" });
    }

    const { jose, JWKS } = await getJose();
    const base = process.env.CLIENT_URL;
    const { payload } = await jose.jwtVerify(token, JWKS, {
      issuer: base,
      audience: base,
    });

    // Always read the role from the database, never trust the token for it
    const db = await getDb();
    const user = await db.collection("user").findOne({ email: payload.email });
    if (!user) {
      return res.status(401).json({ message: "Unauthorized: user not found" });
    }
    if (user.status === "inactive") {
      return res.status(403).json({ message: "Your account is deactivated" });
    }

    req.user = {
      id: user._id.toString(),
      email: user.email,
      name: user.name,
      role: user.role || "customer",
      status: user.status || "active",
    };
    next();
  } catch (err) {
    console.error("verifyToken error:", err.message);
    return res
      .status(401)
      .json({ message: "Unauthorized: invalid or expired token" });
  }
}

const requireRole =
  (...roles) =>
  (req, res, next) => {
    if (!req.user || !roles.includes(req.user.role)) {
      return res
        .status(403)
        .json({ message: "Forbidden: you do not have access" });
    }
    next();
  };

module.exports = { verifyToken, requireRole };