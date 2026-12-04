// Vercel serverless belépési pont. A Vercel minden /api/* kérést ide
// irányít (lásd vercel.json), és ez a fájl csak átadja a kérést a
// src/app.js-ben definiált, a cPanel-es server.js-szel AZONOS Express
// alkalmazásnak — nem indít saját szervert, a Vercel maga kezeli a
// kérés/válasz ciklust.

require("dotenv").config();
const app = require("../src/app");

module.exports = app;
