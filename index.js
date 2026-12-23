require("dotenv").config();
const express = require("express");
const cors = require("cors");

const app = express();

app.use(
  cors({
    origin: [process.env.CLIENT_URL, "http://localhost:3000"],
    credentials: true,
  })
);
app.use(express.json());

app.get("/", (req, res) => {
  res.send("CaterPro server running");
});

app.use("/api/categories", require("./routes/categories"));
app.use("/api/packages", require("./routes/packages"));
app.use("/api/me", require("./routes/me"));
app.use("/api/reviews", require("./routes/reviews"));
app.use("/api/contact", require("./routes/contact"));
app.use("/api/bookings", require("./routes/bookings"));
app.use("/api/stats", require("./routes/stats"));
app.use("/api/manager/packages", require("./routes/manager-packages"));
app.use("/api/manager", require("./routes/manager"));
app.use("/api/payments", require("./routes/payments"));
app.use("/api/admin", require("./routes/admin"));
app.use("/api/ai", require("./routes/ai"));
app.use((req, res) => {
  res.status(404).json({ message: "Route not found" });
});

if (!process.env.VERCEL) {
  app.listen(process.env.PORT || 5000, () => {
    console.log("Server running on port", process.env.PORT || 5000);
  });
}

module.exports = app;
