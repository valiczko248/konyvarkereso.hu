-- ============================================================
-- Könyv-árösszehasonlító — adatbázis séma (PostgreSQL / Supabase)
-- ============================================================
-- Elvek:
--   * Bolt-független: tetszőleges számú merchant felvehető kódmódosítás nélkül.
--   * ISBN az elsődleges matching-kulcs a könyvek összevonásához.
--   * Árkövetés: minden feed-lekéréskor új "offer_snapshot" sor, nem felülírás ->
--     ebből megy az árhisztória/grafikon és a "legalacsonyabb ár 30 napja" jelzés.
--   * Affiliate linkeket és jutalék-% is a merchant szintjén, hogy bolt-specifikus
--     link-sablon (pl. query param becsatolt partner-azonosítóval) könnyen generálható.
-- ============================================================

create extension if not exists pgcrypto;
create extension if not exists pg_trgm;

-- ------------------------------------------------------------
-- 1) MERCHANTS — a boltok/antikváriumok törzsadata
-- ------------------------------------------------------------
create table merchants (
    id                  uuid primary key default gen_random_uuid(),
    slug                text unique not null,              -- pl. 'libri', 'lira', 'antikvarium-hu'
    display_name        text not null,                     -- pl. 'Libri'
    homepage_url        text,
    logo_url            text,

    merchant_type       text not null default 'new'
                         check (merchant_type in ('new', 'antiquarian', 'marketplace')),
                         -- 'new' = új könyv bolt, 'antiquarian' = antikvárium,
                         -- 'marketplace' = több eladós (pl. Moly.hu nem is ide tartozik, inkább adatforrás)

    -- Feed / integráció infó
    feed_type           text check (feed_type in ('xml', 'csv', 'api', 'manual', 'scrape')),
    feed_url             text,
    feed_fetch_interval_minutes integer default 1440,       -- naponta egyszer alapértelmezetten
    last_feed_fetch_at  timestamptz,
    last_feed_status    text check (last_feed_status in ('ok', 'error', 'pending')),

    -- Affiliate infó
    has_affiliate_program boolean not null default false,
    affiliate_network    text,                              -- pl. 'direct', 'awin', 'tradetracker', null ha nincs
    affiliate_commission_pct numeric(5,2),                   -- pl. 5.00 = 5%
    affiliate_link_template text,
                         -- pl. 'https://www.libri.hu/kiadvanyok/{product_slug}.html?aff={affiliate_id}'
                         -- a {placeholder}-eket a link-generátor tölti ki

    -- Szállítási díj modellezéshez (a kosár-optimalizálóhoz)
    default_shipping_fee_huf integer,                        -- egyszerű, fix díj (MVP)
    free_shipping_threshold_huf integer,                     -- felette ingyenes szállítás, ha van

    is_active           boolean not null default true,
    created_at          timestamptz not null default now(),
    updated_at          timestamptz not null default now()
);

comment on table merchants is 'Minden ár-forrás (online könyvesbolt, antikvárium) törzsadata, feed- és affiliate-konfigurációval.';


-- ------------------------------------------------------------
-- 2) BOOKS — a mű/kiadás törzsadata, ISBN-re normalizálva
-- ------------------------------------------------------------
create table books (
    id                  uuid primary key default gen_random_uuid(),

    isbn13              text unique,                        -- normalizált, kötőjelek nélkül, 13 jegyű
    isbn10              text,                                -- régi kiadásokhoz, ha csak ez ismert

    title               text not null,
    subtitle            text,
    authors             text[] not null default '{}',
    publisher           text,
    publication_year    integer,
    language            text default 'hu',

    cover_image_url     text,
    description         text,

    -- kategorizáláshoz / szűréshez
    category            text,                                -- pl. 'szépirodalom', 'gyerekkönyv', 'szakkönyv'

    -- Moly.hu-ból vagy más forrásból hozott közösségi metaadat (opcionális enrichment)
    moly_url            text,
    moly_rating          numeric(3,2),
    moly_rating_count    integer,

    created_at          timestamptz not null default now(),
    updated_at          timestamptz not null default now()
);

create index idx_books_isbn13 on books (isbn13);
create index idx_books_title_trgm on books using gin (title gin_trgm_ops);

comment on table books is 'Egyedi mű/kiadás, ISBN13 alapján dedupe-olva a feldolgozás során.';


-- ------------------------------------------------------------
-- 3) MERCHANT_PRODUCTS — a bolt saját oldalán szereplő "lap" egy könyvhöz
-- ------------------------------------------------------------
-- Egy könyvnek egy boltnál több "merchant_product" is lehet, pl. ha az
-- antikváriumnak több eladója kínálja különböző állapotban/áron ugyanazt az ISBN-t.
create table merchant_products (
    id                  uuid primary key default gen_random_uuid(),
    merchant_id         uuid not null references merchants(id) on delete cascade,
    book_id             uuid references books(id) on delete set null,
                         -- nullable: amíg a feed-import nem tudja ISBN-hez kötni (pl. hiányzó ISBN a feedben)

    external_product_id text,                                -- a bolt saját cikkszáma/slug-ja
    product_url         text not null,                       -- affiliate link generálás alapja

    raw_isbn            text,                                -- amit a feedből kaptunk, mielőtt normalizáltuk
    raw_title           text,                                -- fallback, ha a book_id nincs kitöltve

    condition           text default 'new'
                         check (condition in ('new', 'used_like_new', 'used_good', 'used_acceptable')),

    is_in_stock         boolean not null default true,

    created_at          timestamptz not null default now(),
    updated_at          timestamptz not null default now(),

    unique (merchant_id, external_product_id)
);

create index idx_merchant_products_book_id on merchant_products (book_id);
create index idx_merchant_products_raw_isbn on merchant_products (raw_isbn);

comment on table merchant_products is 'Egy könyv egy boltnál elérhető konkrét ajánlat-lapja (cikkszám, URL, állapot).';


-- ------------------------------------------------------------
-- 4) OFFER_SNAPSHOTS — árhisztória: minden feed-lekéréskor új sor
-- ------------------------------------------------------------
create table offer_snapshots (
    id                  bigint generated always as identity primary key,
    merchant_product_id uuid not null references merchant_products(id) on delete cascade,

    price_huf           integer not null,
    list_price_huf       integer,                            -- "eredeti ár", ha van áthúzott ár
    is_in_stock          boolean not null default true,

    fetched_at          timestamptz not null default now()
);

create index idx_offer_snapshots_product_fetched
    on offer_snapshots (merchant_product_id, fetched_at desc);

comment on table offer_snapshots is 'Árpillanatkép minden feed-futáskor; a legújabb sor = aktuális ár, a történet = árgrafikon.';

-- Gyors elérés "mi az aktuális ár" lekérdezésekhez (materializált view, cron-ból frissítve)
create materialized view current_offers as
select distinct on (merchant_product_id)
    merchant_product_id,
    price_huf,
    list_price_huf,
    is_in_stock,
    fetched_at
from offer_snapshots
order by merchant_product_id, fetched_at desc;

create unique index idx_current_offers_product on current_offers (merchant_product_id);

comment on materialized view current_offers is 'Minden merchant_product legutóbbi ár-pillanatképe. Refresh: cron után "refresh materialized view concurrently current_offers".';


-- ------------------------------------------------------------
-- 5) USERS / affiliate-kattintás követés (az üzleti modellhez)
-- ------------------------------------------------------------
create table outbound_clicks (
    id                  bigint generated always as identity primary key,
    merchant_product_id uuid not null references merchant_products(id) on delete set null,
    merchant_id         uuid not null references merchants(id),

    session_id          text,                                -- anonim session-azonosító (cookie), nem user fiók
    clicked_at          timestamptz not null default now(),

    -- kosár-optimalizáló kontextusból jött-e a klikk, vagy sima keresésből
    source_context      text check (source_context in ('search', 'book_detail', 'cart_optimizer'))
);

create index idx_outbound_clicks_merchant_time on outbound_clicks (merchant_id, clicked_at);

comment on table outbound_clicks is 'Kimenő affiliate-kattintások naplózása — jutalék-becsléshez és bolt-teljesítmény reportokhoz.';
