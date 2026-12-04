// Önálló indítópont — EZT futtatja a cPanel "Setup Node.js App" (Application
// startup file: server.js), és ezt futtatod helyben is: `npm start`.
// A Vercel-es serverless belépési pont (api/index.js) ugyanezt az
// Express-appot importálja, csak nem itt indítja el a saját szerverét.

require("dotenv").config();
const app = require("./src/app");

const PORT = process.env.PORT || 3000;

app.listen(PORT, () => {
  console.log(`Könyv-árösszehasonlító backend fut: http://localhost:${PORT}`);
});
