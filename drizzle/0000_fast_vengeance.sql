CREATE TABLE `rows` (
	`id` text PRIMARY KEY NOT NULL,
	`table_id` text NOT NULL,
	`org_id` text NOT NULL,
	`parent_row` text,
	`position` integer NOT NULL,
	`cells` text NOT NULL,
	`runs` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX `rows_table` ON `rows` (`table_id`,`position`);--> statement-breakpoint
CREATE TABLE `tables` (
	`id` text PRIMARY KEY NOT NULL,
	`org_id` text NOT NULL,
	`name` text NOT NULL,
	`kind` text NOT NULL,
	`parent_id` text,
	`parent_group` text,
	`source` text,
	`columns` text NOT NULL,
	`created_at` text DEFAULT (current_timestamp) NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `tables_org_name` ON `tables` (`org_id`,`name`);