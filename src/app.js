// A tényleges Express alkalmazás — ezt importálja mind a server.js
// (helyi futtatás / cPanel), mind az api/index.js (Vercel serverless).
// Így garantált, hogy mindhárom helyen PONTOSAN ugyanaz a kód fut.

const express = require("express");
const cors = require("cors");
const path = require("path");

const booksRouter = require("./routes/books");
const cartRouter = require("./routes/cart");

const app = express();

app.use(cors());
app.use(express.json());

app.get("/api/health", (req, res) => {
  res.json({ status: "ok", time: new Date().toISOString() });
});

app.use("/api/books", booksRouter);
app.use("/api/cart", cartRouter);

// Frontend (public/) — helyben és cPanelen az Express szolgálja ki;
// Vercelen a public/ mappát a Vercel statikusan adja, ide el sem jut.
app.use(express.static(path.join(__dirname, "..", "public")));

// 404 — path mintázat nélkül, hogy Express 4-ben és 5-ben is ugyanúgy működjön
app.use((req, res) => {
  res.status(404).json({ error: "not_found", path: req.path });
});

// Egységes hibaválasz, hogy a frontend mindig JSON-t kapjon, sosem HTML stack trace-t
app.use((err, req, res, next) => {
  console.error(err);
  res.status(err.statusCode || 500).json({ error: err.message || "server_error" });
});

module.exports = app;
