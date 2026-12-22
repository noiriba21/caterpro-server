require("dotenv").config();
const { getDb } = require("./db");

const reviews = [
  {
    customerName: "Nusrat Jahan",
    rating: 5,
    packageName: "Royal Wedding Feast",
    comment:
      "The food was delicious and the team was professional from start to finish. Our guests are still talking about the biryani.",
  },
  {
    customerName: "Tanvir Ahmed",
    rating: 5,
    packageName: "Corporate Lunch Box",
    comment:
      "Boxes arrived on time and neatly packed. Booking was simple and the price was exactly as listed.",
  },
  {
    customerName: "Farhana Akter",
    rating: 4,
    packageName: "Birthday Celebration Bash",
    comment:
      "My daughter's party was a hit. The kids loved the nuggets and the cake slices. Will book again.",
  },
];

async function run() {
  const db = await getDb();
  await db.collection("reviews").deleteMany({ isSeed: true });
  await db
    .collection("reviews")
    .insertMany(reviews.map((r) => ({ ...r, isSeed: true, createdAt: new Date() })));
  console.log("Reviews seeded");
  process.exit(0);
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});