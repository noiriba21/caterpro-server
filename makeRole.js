require("dotenv").config();
const { getDb } = require("./db");

async function run() {
  const [email, role] = process.argv.slice(2);
  if (!email || !["admin", "manager", "customer"].includes(role)) {
    console.log("Usage: node makeRole.js <email> <admin|manager|customer>");
    process.exit(1);
  }
  const db = await getDb();
  const result = await db
    .collection("user")
    .updateOne({ email }, { $set: { role, status: "active" } });
  console.log(
    result.matchedCount
      ? `Done: ${email} is now ${role}`
      : "No user found with that email"
  );
  process.exit(0);
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});