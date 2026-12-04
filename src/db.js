// Postgres-kapcsolat — szándékosan külső, hosztolt Postgres felé megy
// (pl. Supabase, Neon), nem a webszerver saját gépén.
//
// Ennek az az előnye, hogy mindegy, hol fut maga a Node-szerver
// (helyben, Vercelen, vagy később cPanelen) — a DATABASE_URL
// környezeti változó átírásával ugyanaz a kód bárhonnan eléri
// ugyanazt az adatbázist, kódmódosítás nélkül.

const { Pool } = require("pg");

if (!process.env.DATABASE_URL) {
  throw new Error(
    "Hiányzik a DATABASE_URL környezeti változó. Másold le a .env.example-t .env néven, és töltsd ki."
  );
}

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl:
    process.env.DATABASE_SSL === "false"
      ? false
      : { rejectUnauthorized: false },
});

module.exports = { pool };
