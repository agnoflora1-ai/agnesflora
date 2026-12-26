import { z } from "zod";
import { PLANT_CATEGORIES } from "@agnesflora/constants";

export const plantCategorySchema = z.enum(
  PLANT_CATEGORIES as [typeof PLANT_CATEGORIES[number], ...typeof PLANT_CATEGORIES[number][]]
);

export const plantSearchParamsSchema = z.object({
  search: z.string().trim().max(120).optional(),
  category: plantCategorySchema.optional(),
  page: z.coerce.number().int().min(1).max(500).default(1),
  page_size: z.coerce.number().int().min(1).max(50).default(12),
});

export const qrCodeParamSchema = z
  .string()
  .trim()
  .regex(/^[A-Za-z0-9_-]{6,64}$/, "Invalid QR code format.");

export const loginCredentialsSchema = z.object({
  email: z.string().trim().email("Enter a valid institutional email address."),
  password: z.string().min(8, "Password must be at least 8 characters."),
});

export const notificationPreferencesSchema = z.object({
  push_enabled: z.boolean(),
  submission_updates: z.boolean(),
  app_updates: z.boolean(),
  announcements: z.boolean(),
});

export const profileUpdateSchema = z.object({
  full_name: z.string().trim().min(1).max(160).optional(),
  phone: z.string().trim().min(7).max(24).optional(),
  academic_year: z.string().trim().min(2).max(40).optional(),
  theme_preference: z.enum(["system", "light", "dark"]).optional(),
  notification_preferences: notificationPreferencesSchema.optional(),
});

export const forgotPasswordSchema = z.object({
  email: z.string().trim().email("Enter a valid institutional email address."),
});

export const changePasswordSchema = z
  .object({
    new_password: z
      .string()
      .min(8, "Password must be at least 8 characters.")
      .max(128, "Password is too long."),
    confirm_password: z.string().min(8, "Please confirm your new password."),
  })
  .refine((data) => data.new_password === data.confirm_password, {
    message: "Passwords do not match.",
    path: ["confirm_password"],
  });

export const appReleaseMetadataSchema = z.object({
  channel: z.enum(["internal", "staging", "production"]).default("production"),
  version_name: z
    .string()
    .regex(/^[0-9]+\.[0-9]+\.[0-9]+([+-][A-Za-z0-9.-]+)?$/, "Use SemVer format (e.g. 1.0.0)."),
  version_code: z.number().int().positive(),
  release_notes: z.string().max(4000).default(""),
  min_supported_version_code: z.number().int().positive(),
  is_mandatory: z.boolean().default(false),
  sha256_checksum: z.string().regex(/^[a-fA-F0-9]{64}$/, "SHA-256 checksum must be 64 hex chars."),
});

export const plantSubmissionDraftSchema = z.object({
  common_name: z.string().trim().max(180).optional(),
  scientific_name: z.string().trim().max(220).optional(),
  kannada_name: z.string().trim().max(180).optional(),
  malayalam_name: z.string().trim().max(180).optional(),
  hindi_name: z.string().trim().max(180).optional(),
  other_names: z.string().trim().max(300).optional(),
  category: plantCategorySchema.optional(),
  growth_type: z.string().trim().max(80).optional(),
  kingdom: z.string().trim().max(120).optional(),
  division: z.string().trim().max(120).optional(),
  class_name: z.string().trim().max(120).optional(),
  order_name: z.string().trim().max(120).optional(),
  family: z.string().trim().max(120).optional(),
  genus: z.string().trim().max(120).optional(),
  species: z.string().trim().max(120).optional(),
  general_description: z.string().trim().max(3000).optional(),
  leaf_characteristics: z.string().trim().max(1500).optional(),
  flower_characteristics: z.string().trim().max(1500).optional(),
  fruit_characteristics: z.string().trim().max(1500).optional(),
  stem_characteristics: z.string().trim().max(1500).optional(),
  root_characteristics: z.string().trim().max(1500).optional(),
  flowering_season: z.string().trim().max(160).optional(),
  special_characteristics: z.string().trim().max(1500).optional(),
  habitat: z.string().trim().max(500).optional(),
  native_region: z.string().trim().max(300).optional(),
  origin_type: z.enum(["NATIVE", "EXOTIC", "UNKNOWN"]).optional(),
  sunlight_requirements: z.string().trim().max(200).optional(),
  watering_requirements: z.string().trim().max(200).optional(),
  soil_type: z.string().trim().max(200).optional(),
  growing_conditions: z.string().trim().max(1000).optional(),
  conservation_status: z
    .enum([
      "UNKNOWN",
      "LEAST_CONCERN",
      "NEAR_THREATENED",
      "VULNERABLE",
      "ENDANGERED",
      "CRITICALLY_ENDANGERED",
      "CULTIVATED",
    ])
    .optional(),
  medicinal_uses: z.string().trim().max(2000).optional(),
  ornamental_uses: z.string().trim().max(1500).optional(),
  culinary_uses: z.string().trim().max(1500).optional(),
  ecological_importance: z.string().trim().max(2000).optional(),
  other_uses: z.string().trim().max(1500).optional(),
  interesting_facts: z.string().trim().max(1500).optional(),
  toxicity_info: z.string().trim().max(1000).optional(),
  college_block: z.string().trim().max(160).optional(),
  garden_area: z.string().trim().max(160).optional(),
  location_description: z.string().trim().max(500).optional(),
  latitude: z.number().min(-90).max(90).nullable().optional(),
  longitude: z.number().min(-180).max(180).nullable().optional(),
});

export const plantSubmissionFinalSchema = plantSubmissionDraftSchema.extend({
  common_name: z.string().trim().min(2, "Common name is required.").max(180),
  scientific_name: z.string().trim().min(2, "Scientific name is required.").max(220),
});

export type PlantSearchParams = z.infer<typeof plantSearchParamsSchema>;
export type LoginCredentials = z.infer<typeof loginCredentialsSchema>;
export type ProfileUpdateInput = z.infer<typeof profileUpdateSchema>;
export type AppReleaseMetadataInput = z.infer<typeof appReleaseMetadataSchema>;
