// SQLite store: single writer (docs/DATA-MODEL.md). Opens with WAL, foreign keys, busy_timeout,
// and applies pending migrations from migrations/ (recorded in schema_migrations).
import { randomUUID } from "node:crypto";
import { mkdirSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import Database from "better-sqlite3";
import { drizzle, type BetterSQLite3Database } from "drizzle-orm/better-sqlite3";
import {
  normalizeUrl,
  ObservationSchema,
  PageSchema,
  SiteSchema,
  type Observation,
  type Page,
  type Site,
} from "../domain.js";
import * as schema from "./schema.js";

// Same depth from src/db and dist/db, so this resolves in both.
const MIGRATIONS_DIR = fileURLToPath(new URL("../../migrations", import.meta.url));

export type Store = {
  sqlite: Database.Database;
  db: BetterSQLite3Database<typeof schema>;
  close: () => void;
};

export function openStore(path: string): Store {
  if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true });
  const sqlite = new Database(path);
  try {
    sqlite.pragma("journal_mode = WAL");
    sqlite.pragma("foreign_keys = ON");
    sqlite.pragma("busy_timeout = 5000");
    applyMigrations(sqlite);
  } catch (err) {
    sqlite.close(); // not a database: do not keep the file open (Windows cannot delete an open file)
    throw err;
  }
  return {
    sqlite,
    db: drizzle(sqlite, { schema }),
    close: () => sqlite.close(),
  };
}

// Returns the file names applied in this call. Re-running is a no-op.
export function applyMigrations(sqlite: Database.Database): string[] {
  sqlite.exec(
    "CREATE TABLE IF NOT EXISTS schema_migrations (version INTEGER PRIMARY KEY, name TEXT NOT NULL, applied_at TEXT NOT NULL)",
  );
  const done = new Set(
    sqlite.prepare("SELECT version FROM schema_migrations").pluck().all() as number[],
  );
  const files = readdirSync(MIGRATIONS_DIR)
    .filter((f) => /^\d{4}_.+\.sql$/.test(f))
    .sort();

  const applied: string[] = [];
  for (const file of files) {
    const version = Number(file.slice(0, 4));
    if (done.has(version)) continue;
    const sql = readFileSync(join(MIGRATIONS_DIR, file), "utf8");
    sqlite.transaction(() => {
      sqlite.exec(sql);
      sqlite
        .prepare("INSERT INTO schema_migrations (version, name, applied_at) VALUES (?, ?, ?)")
        .run(version, file, new Date().toISOString());
    })();
    applied.push(file);
  }
  return applied;
}

// All statements on the store's connection inside fn share one transaction; a throw rolls back.
export function withTransaction<T>(store: Store, fn: () => T): T {
  return store.sqlite.transaction(fn)();
}


export type EnsureSiteOptions = { name?: string; sitemapUrl?: string; urlCap?: number; allowAnother?: boolean };

// A second site needs allowAnother (it is listed in awesome-seo.json), so that a typo cannot open one. Creates the row for this origin, or updates only the fields that were passed.
export function ensureSite(store: Store, origin: string, options: EnsureSiteOptions = {}): string {
  const canonical = new URL(normalizeUrl(origin)).origin;
  const existing = store.sqlite
    .prepare("SELECT id, name, sitemap_url AS sitemapUrl, url_cap AS urlCap FROM sites WHERE canonical_origin = ?")
    .get(canonical) as { id: string; name: string; sitemapUrl: string | null; urlCap: number } | undefined;
  if (existing) {
    const next = {
      name: options.name ?? existing.name,
      sitemapUrl: options.sitemapUrl === undefined ? existing.sitemapUrl : normalizeUrl(options.sitemapUrl),
      urlCap: options.urlCap ?? existing.urlCap,
    };
    if (next.name !== existing.name || next.sitemapUrl !== existing.sitemapUrl || next.urlCap !== existing.urlCap) {
      upsertSite(store, {
        id: existing.id,
        name: next.name,
        canonicalOrigin: canonical,
        sitemapUrl: next.sitemapUrl,
        urlCap: next.urlCap,
        createdAt: new Date().toISOString(),
      });
    }
    return existing.id;
  }
  const others = store.sqlite.prepare("SELECT canonical_origin AS o FROM sites").all() as { o: string }[];
  if (others.length > 0 && !options.allowAnother) {
    throw new Error(
      `Database already has a site (${others.map((r) => r.o).join(", ")}). To add ${canonical}, list it in awesome-seo.json ("sites") or run: awesome-seo seed --origin ${canonical}`,
    );
  }
  const id = randomUUID();
  upsertSite(store, {
    id,
    name: options.name ?? new URL(canonical).hostname,
    canonicalOrigin: canonical,
    sitemapUrl: normalizeUrl(options.sitemapUrl ?? `${canonical}/sitemap.xml`),
    urlCap: options.urlCap ?? 500,
    createdAt: new Date().toISOString(),
  });
  return id;
}

// With several sites in one database, a snapshot ingested under the wrong --origin would mix them. Refuses a URL
// whose host is another stored site's; hosts that no site owns (a CDN, a subdomain) pass.
export function assertNotAnotherSite(store: Store, siteId: string, urls: string[]): void {
  const sites = store.sqlite.prepare("SELECT id, canonical_origin AS origin FROM sites").all() as { id: string; origin: string }[];
  const own = sites.filter((s) => s.id === siteId).map((s) => new URL(s.origin).host);
  const others = new Map(sites.filter((s) => s.id !== siteId && !own.includes(new URL(s.origin).host)).map((s) => [new URL(s.origin).host, s.origin]));
  if (own.length === 0 || others.size === 0) return; // an unknown site id fails on the foreign key instead
  for (const url of urls) {
    const other = others.get(new URL(url).host);
    if (other) throw new Error(`${url} belongs to ${other}, another site in this database; pass --origin ${other}.`);
  }
}

export function upsertSite(store: Store, input: Site): void {
  const site = SiteSchema.parse(input);
  store.db
    .insert(schema.sites)
    .values(site)
    .onConflictDoUpdate({
      target: schema.sites.id,
      set: {
        name: site.name,
        canonicalOrigin: site.canonicalOrigin,
        sitemapUrl: site.sitemapUrl,
        urlCap: site.urlCap,
      },
    })
    .run();
}

// Keyed by (siteId, url). Re-seeing a page updates lastmod and lastSeenAt only.
export function upsertPage(store: Store, input: Page): void {
  const page = PageSchema.parse({ ...input, url: normalizeUrl(input.url) });
  store.db
    .insert(schema.pages)
    .values(page)
    .onConflictDoUpdate({
      target: [schema.pages.siteId, schema.pages.url],
      set: { lastmod: page.lastmod, lastSeenAt: page.lastSeenAt },
    })
    .run();
}

export function insertObservation(store: Store, input: Observation): void {
  const { dimensions, provenance, ...row } = ObservationSchema.parse(input);
  store.db
    .insert(schema.observations)
    .values({
      ...row,
      dimensionsJson: dimensions === null ? null : JSON.stringify(dimensions),
      provenanceJson: provenance === null ? null : JSON.stringify(provenance),
    })
    .run();
}
