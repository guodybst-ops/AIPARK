CREATE TABLE `app_state` (
	`key` text PRIMARY KEY NOT NULL,
	`value` text NOT NULL,
	`updated_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL
);
--> statement-breakpoint
CREATE TABLE `monitor_sources` (
	`id` text PRIMARY KEY NOT NULL,
	`track` text NOT NULL,
	`name` text NOT NULL,
	`fakeid` text DEFAULT '' NOT NULL,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `monitor_sources_track_name_idx` ON `monitor_sources` (`track`,`name`);