// Postgres-kapcsolat — szándékosan külső, hosztolt Postgres felé megy
// (pl. Supabase, Neon), nem a webszerver saját gépén.
//
// Ennek az az előnye, hogy mindegy, hol fut maga a Node-szerver
// (helyben, Vercelen, vagy később cPanelen) — a DATABASE_URL
// környezeti változó átírásával ugyanaz a kód bárhonnan eléri
// ugyanazt az adatbázist, kódmódosítás nélkül.
//
// A kapcsolat LUSTÁN (lazy) jön létre, az első tényleges lekérdezéskor —
// szándékosan, hogy a DATABASE_URL hiánya (pl. még be nem állított éles
// adatbázis esetén) ne akassza meg magát a szerver indulását: a
// /api/health és hasonló, adatbázist nem használó végpontok DATABASE_URL
// nélkül is válaszolnak, és csak a ténylegesen DB-t használó kérés bukik
// el egy világos hibaüzenettel.

const { Pool } = require("pg");

let realPool = null;

function getPool() {
  if (realPool) return realPool;

  if (!process.env.DATABASE_URL) {
    throw new Error(
      "Hiányzik a DATABASE_URL környezeti változó — az adatbázist igénylő végpontok " +
        "emiatt nem elérhetők. Helyben: másold le a .env.example-t .env néven és töltsd " +
        "ki; Vercelen/cPanelen: állítsd be a projekt Environment Variables alatt."
    );
  }

  realPool = new Pool({
    connectionString: process.env.DATABASE_URL,
    ssl:
      process.env.DATABASE_SSL === "false"
        ? false
        : { rejectUnauthorized: false },
  });
  return realPool;
}

// A meglévő route-kód `pool.query(...)`-t hív — ezt a vékony wrappert
// adjuk a kezükbe, ami csak az első tényleges híváskor nyúl a valódi
// Poolhoz, így az importálás maga sosem dobhat kivételt.
const pool = {
  query: (...args) => getPool().query(...args),
  connect: (...args) => getPool().connect(...args),
  end: (...args) => (realPool ? realPool.end(...args) : Promise.resolve()),
};

module.exports = { pool };
