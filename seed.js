require("dotenv").config();
const { ObjectId } = require("mongodb");
const { getDb } = require("./db");

const img = (id) =>
  `https://images.unsplash.com/photo-${id}?auto=format&fit=crop&w=1000&q=80`;

const item = (name, description, category) => ({
  id: new ObjectId().toString(),
  name,
  description,
  category,
  image: "",
});

const categories = [
  { name: "Wedding Catering", slug: "wedding", description: "Grand menus for your big day.", image: img("1414235077428-338989a2e8c0") },
  { name: "Corporate Catering", slug: "corporate", description: "Lunch boxes and buffets for meetings and conferences.", image: img("1504674900247-0877df9cc836") },
  { name: "Birthday Catering", slug: "birthday", description: "Fun, colourful food for birthday parties.", image: img("1476224203421-9ac39bcb3327") },
  { name: "Outdoor Catering", slug: "outdoor", description: "BBQ and live-counter setups for open-air events.", image: img("1555939594-58d7cb561ad1") },
  { name: "Family Event Catering", slug: "family", description: "Homely meals for gatherings and get-togethers.", image: img("1540189549336-e6e99c3679fe") },
];

const packages = [
  {
    name: "Royal Wedding Feast",
    category: "wedding",
    shortDescription: "A grand multi-course spread for your big day.",
    description: "Traditional wedding favourites served buffet-style with serving staff, elegant table setup and full cleanup.",
    image: img("1414235077428-338989a2e8c0"),
    pricePerPerson: 1200,
    minGuests: 100,
    additionalInfo: "Includes serving staff, table setup and cleanup.",
    isFeatured: true,
    menuItems: [
      item("Mixed Vegetable Salad", "Fresh seasonal vegetables with lemon dressing", "Appetizer"),
      item("Beef Kacchi Biryani", "Slow-cooked aromatic rice with tender beef", "Main Course"),
      item("Chicken Roast", "Rich, mildly spiced roast chicken", "Main Course"),
      item("Firni", "Creamy rice pudding with cardamom", "Dessert"),
      item("Borhani", "Spiced yoghurt drink", "Beverage"),
    ],
  },
  {
    name: "Corporate Lunch Box",
    category: "corporate",
    shortDescription: "Neat, filling lunch boxes for your team.",
    description: "Individually packed lunch boxes, delivered on time for meetings, trainings and office events.",
    image: img("1504674900247-0877df9cc836"),
    pricePerPerson: 450,
    minGuests: 30,
    additionalInfo: "Eco-friendly packaging. Delivery included within Chattogram city.",
    isFeatured: true,
    menuItems: [
      item("Green Salad", "Cucumber, tomato and carrot", "Appetizer"),
      item("Chicken Polao", "Fragrant rice with spiced chicken", "Main Course"),
      item("Mixed Vegetable Curry", "Light home-style vegetables", "Main Course"),
      item("Mishti Doi", "Sweet set yoghurt", "Dessert"),
      item("Mineral Water", "500ml bottle", "Beverage"),
    ],
  },
  {
    name: "Birthday Celebration Bash",
    category: "birthday",
    shortDescription: "Colourful party food everyone loves.",
    description: "Kid-friendly and adult-friendly party menu with a cake slice for every guest.",
    image: img("1476224203421-9ac39bcb3327"),
    pricePerPerson: 500,
    minGuests: 30,
    additionalInfo: "Cake table decoration available on request.",
    isFeatured: true,
    menuItems: [
      item("Chicken Nuggets", "Crispy golden nuggets with dip", "Appetizer"),
      item("Chicken Fried Rice", "Wok-tossed rice with vegetables", "Main Course"),
      item("Beef Burger Sliders", "Mini burgers with cheese", "Main Course"),
      item("Birthday Cake Slice", "Vanilla cream cake", "Dessert"),
      item("Fruit Punch", "Chilled mixed fruit drink", "Beverage"),
    ],
  },
  {
    name: "Smoky BBQ Garden Night",
    category: "outdoor",
    shortDescription: "Live grill and smoky flavours for open-air events.",
    description: "A live BBQ counter with grilled specialities, perfect for garden parties and rooftop evenings.",
    image: img("1555939594-58d7cb561ad1"),
    pricePerPerson: 900,
    minGuests: 40,
    additionalInfo: "Grill station and chefs included. Open space with power access required.",
    isFeatured: true,
    menuItems: [
      item("Grilled Chicken Tikka", "Yoghurt-marinated chicken from the grill", "Appetizer"),
      item("Beef Seekh Kabab", "Minced beef skewers with herbs", "Main Course"),
      item("Butter Naan", "Soft tandoor-style bread", "Main Course"),
      item("Caramel Pudding", "Silky egg custard", "Dessert"),
      item("Lemon Mint Cooler", "Refreshing mint lemonade", "Beverage"),
    ],
  },
  {
    name: "Family Gathering Classic",
    category: "family",
    shortDescription: "Homely, comforting food for get-togethers.",
    description: "Warm home-style dishes for family dinners, aqiqah and small celebrations.",
    image: img("1540189549336-e6e99c3679fe"),
    pricePerPerson: 550,
    minGuests: 15,
    additionalInfo: "Ideal for small groups. Serving dishes provided.",
    isFeatured: false,
    menuItems: [
      item("Shami Kabab", "Lentil and meat patties", "Appetizer"),
      item("Plain Polao", "Fragrant white rice", "Main Course"),
      item("Chicken Korma", "Creamy, mildly spiced chicken", "Main Course"),
      item("Semai", "Sweet vermicelli dessert", "Dessert"),
      item("Sweet Lassi", "Chilled yoghurt drink", "Beverage"),
    ],
  },
  {
    name: "Executive Conference Buffet",
    category: "corporate",
    shortDescription: "A polished buffet for seminars and conferences.",
    description: "Continental and local dishes served buffet-style with tea and coffee service.",
    image: img("1504674900247-0877df9cc836"),
    pricePerPerson: 750,
    minGuests: 50,
    additionalInfo: "Tea and coffee corner included.",
    isFeatured: false,
    menuItems: [
      item("Chicken Caesar Salad", "Crisp lettuce, chicken and parmesan", "Appetizer"),
      item("Grilled Fish with Herbs", "Pan-grilled fish fillet", "Main Course"),
      item("Pasta Alfredo", "Creamy white-sauce pasta", "Main Course"),
      item("Chocolate Brownie", "Warm fudgy brownie", "Dessert"),
      item("Coffee and Tea", "Freshly brewed", "Beverage"),
    ],
  },
];

async function run() {
  const db = await getDb();

  // Optional: node seed.js manager@email.com  -> packages go to that manager
  let manager = { id: "demo-manager", name: "Royal Feast Catering" };
  const managerEmail = process.argv[2];
  if (managerEmail) {
    const user = await db.collection("user").findOne({ email: managerEmail });
    if (!user) throw new Error("No user found with that email");
    manager = { id: user._id.toString(), name: user.businessName || user.name };
  }

  await db.collection("categories").deleteMany({ isSeed: true });
  await db.collection("categories").insertMany(
    categories.map((c) => ({ ...c, isSeed: true, createdAt: new Date() }))
  );

  await db.collection("packages").deleteMany({ isSeed: true });
  await db.collection("packages").insertMany(
    packages.map((p) => ({
      ...p,
      categoryName: categories.find((c) => c.slug === p.category).name,
      managerId: manager.id,
      businessName: manager.name,
      status: "active",
      isSeed: true,
      createdAt: new Date(),
      updatedAt: new Date(),
    }))
  );

  console.log("Seed complete");
  process.exit(0);
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});