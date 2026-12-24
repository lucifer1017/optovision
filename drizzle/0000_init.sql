CREATE TYPE "public"."eye" AS ENUM('OD', 'OS');--> statement-breakpoint
CREATE TYPE "public"."horizontal_base" AS ENUM('in', 'out');--> statement-breakpoint
CREATE TYPE "public"."vertical_base" AS ENUM('up', 'down');--> statement-breakpoint
CREATE TABLE "customers" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"full_name" text NOT NULL,
	"name_key" text GENERATED ALWAYS AS (lower(full_name)) STORED NOT NULL,
	"phone" text NOT NULL,
	"email" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "customers_name_check" CHECK (length(trim("customers"."full_name")) between 1 and 120),
	CONSTRAINT "customers_phone_check" CHECK ("customers"."phone" ~ '^\+[1-9][0-9]{6,14}$')
);
--> statement-breakpoint
CREATE TABLE "prescription_eyes" (
	"prescription_id" uuid NOT NULL,
	"eye" "eye" NOT NULL,
	"sph" numeric(4, 2) NOT NULL,
	"cyl" numeric(4, 2),
	"axis" smallint,
	"add_power" numeric(3, 2),
	"pd" numeric(3, 1),
	"prism_h" numeric(4, 2),
	"base_h" "horizontal_base",
	"prism_v" numeric(4, 2),
	"base_v" "vertical_base",
	"visual_acuity" text,
	CONSTRAINT "prescription_eyes_prescription_id_eye_pk" PRIMARY KEY("prescription_id","eye"),
	CONSTRAINT "eyes_sph_check" CHECK ("prescription_eyes"."sph" between -30 and 30 and mod("prescription_eyes"."sph", 0.25) = 0),
	CONSTRAINT "eyes_cyl_check" CHECK ("prescription_eyes"."cyl" between -10 and 10 and mod("prescription_eyes"."cyl", 0.25) = 0),
	CONSTRAINT "eyes_axis_check" CHECK ("prescription_eyes"."axis" between 1 and 180),
	CONSTRAINT "eyes_cyl_axis_check" CHECK ((coalesce("prescription_eyes"."cyl", 0) <> 0) = ("prescription_eyes"."axis" is not null)),
	CONSTRAINT "eyes_add_check" CHECK ("prescription_eyes"."add_power" between 0.25 and 4 and mod("prescription_eyes"."add_power", 0.25) = 0),
	CONSTRAINT "eyes_pd_check" CHECK ("prescription_eyes"."pd" between 20 and 45),
	CONSTRAINT "eyes_prism_h_check" CHECK ("prescription_eyes"."prism_h" > 0 and "prescription_eyes"."prism_h" <= 20),
	CONSTRAINT "eyes_prism_v_check" CHECK ("prescription_eyes"."prism_v" > 0 and "prescription_eyes"."prism_v" <= 20),
	CONSTRAINT "eyes_base_h_check" CHECK (("prescription_eyes"."prism_h" is null) = ("prescription_eyes"."base_h" is null)),
	CONSTRAINT "eyes_base_v_check" CHECK (("prescription_eyes"."prism_v" is null) = ("prescription_eyes"."base_v" is null)),
	CONSTRAINT "eyes_va_check" CHECK (length("prescription_eyes"."visual_acuity") <= 20)
);
--> statement-breakpoint
CREATE TABLE "prescriptions" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"customer_id" uuid NOT NULL,
	"submission_id" uuid NOT NULL,
	"exam_date" date NOT NULL,
	"pd_total" numeric(4, 1),
	"vertex_distance" numeric(4, 1),
	"notes" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "prescriptions_submission_id_unique" UNIQUE("submission_id"),
	CONSTRAINT "prescriptions_pd_total_check" CHECK ("prescriptions"."pd_total" between 40 and 85),
	CONSTRAINT "prescriptions_vertex_check" CHECK ("prescriptions"."vertex_distance" between 5 and 25),
	CONSTRAINT "prescriptions_notes_check" CHECK (length("prescriptions"."notes") <= 1000)
);
--> statement-breakpoint
ALTER TABLE "prescription_eyes" ADD CONSTRAINT "prescription_eyes_prescription_id_prescriptions_id_fk" FOREIGN KEY ("prescription_id") REFERENCES "public"."prescriptions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prescriptions" ADD CONSTRAINT "prescriptions_customer_id_customers_id_fk" FOREIGN KEY ("customer_id") REFERENCES "public"."customers"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "customers_phone_name_key" ON "customers" USING btree ("phone","name_key");--> statement-breakpoint
CREATE INDEX "prescriptions_customer_id_idx" ON "prescriptions" USING btree ("customer_id");