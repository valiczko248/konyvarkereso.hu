// Minta-adatok betöltése helyi teszteléshez. NEM éles seed — csak hogy a
// /api/books/search és /api/cart/compare végpontok kipróbálhatók legyenek
// valódi adatbázison, ugyanazokkal a könyvekkel/boltokkal, mint a
// cart_optimizer.py és optimizer.js teszt-példái.

require("dotenv").config();
const { pool } = require("../src/db");

async function main() {
  const client = await pool.connect();
  try {
    await client.query("begin");

    // Takarítás, hogy a script többször is futtatható legyen
    await client.query("delete from offer_snapshots");
    await client.query("delete from merchant_products");
    await client.query("delete from books");
    await client.query("delete from merchants");

    const merchantRows = await client.query(
      `insert into merchants
         (slug, display_name, merchant_type, is_active,
          default_shipping_fee_huf, free_shipping_threshold_huf)
       values
         ('libri', 'Libri', 'new', true, 990, 9990),
         ('lira', 'Líra', 'new', true, 1190, 12000),
         ('antikvarium-hu', 'Antikvárium.hu', 'antiquarian', true, 1500, null)
       returning id, slug`
    );
    const merchantIdBySlug = Object.fromEntries(
      merchantRows.rows.map((r) => [r.slug, r.id])
    );

    const bookRows = await client.query(
      `insert into books (isbn13, title, authors)
       values
         ('9789634051234', 'Harry Potter és a bölcsek köve', array['J. K. Rowling']),
         ('9789634051241', 'Dűne', array['Frank Herbert']),
         ('9789634051258', 'Az Éhezők Viadala', array['Suzanne Collins'])
       returning id, title`
    );
    const bookIdByTitle = Object.fromEntries(
      bookRows.rows.map((r) => [r.title, r.id])
    );

    // merchant_products: melyik bolt, melyik könyvét, milyen URL-en árulja
    const offers = [
      { book: "Harry Potter és a bölcsek köve", merchant: "libri", price: 3990, url: "https://libri.hu/konyv/harry-potter-1" },
      { book: "Harry Potter és a bölcsek köve", merchant: "lira", price: 3790, url: "https://lira.hu/konyv/harry-potter-1" },
      { book: "Dűne", merchant: "libri", price: 4490, url: "https://libri.hu/konyv/dune" },
      { book: "Dűne", merchant: "antikvarium-hu", price: 2200, url: "https://antikvarium.hu/konyv/dune" },
      { book: "Az Éhezők Viadala", merchant: "lira", price: 5290, url: "https://lira.hu/konyv/ehezok-viadala" },
      { book: "Az Éhezők Viadala", merchant: "libri", price: 5490, url: "https://libri.hu/konyv/ehezok-viadala" },
    ];

    for (const o of offers) {
      const mp = await client.query(
        `insert into merchant_products (merchant_id, book_id, product_url, condition, is_in_stock)
         values ($1, $2, $3, 'new', true)
         returning id`,
        [merchantIdBySlug[o.merchant], bookIdByTitle[o.book], o.url]
      );
      await client.query(
        `insert into offer_snapshots (merchant_product_id, price_huf, is_in_stock)
         values ($1, $2, true)`,
        [mp.rows[0].id, o.price]
      );
    }

    await client.query("commit");

    // A current_offers materializált nézetet frissíteni kell, hogy lássa az új sorokat
    await client.query("refresh materialized view current_offers");

    console.log("Seed kész.");
    console.log("Könyv ID-k (ezeket add meg a /api/cart/compare body.bookIds mezőjében):");
    for (const [title, id] of Object.entries(bookIdByTitle)) {
      console.log(`  ${id}  ${title}`);
    }
  } catch (err) {
    await client.query("rollback");
    throw err;
  } finally {
    client.release();
    await pool.end();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
