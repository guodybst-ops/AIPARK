import { sql } from "drizzle-orm";
import { sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";

export const monitorSources = sqliteTable("monitor_sources", {
  id: text("id").primaryKey(),
  track: text("track", { enum: ["AI", "政策"] }).notNull(),
  name: text("name").notNull(),
  fakeid: text("fakeid").notNull().default(""),
  articleUrl: text("article_url").notNull().default(""),
  createdAt: text("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
}, (table) => [uniqueIndex("monitor_sources_track_name_idx").on(table.track, table.name)]);

export const appState = sqliteTable("app_state", {
  key: text("key").primaryKey(),
  value: text("value").notNull(),
  updatedAt: text("updated_at").notNull().default(sql`CURRENT_TIMESTAMP`),
});
