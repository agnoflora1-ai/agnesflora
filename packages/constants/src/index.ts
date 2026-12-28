import type { AppRole, ConservationStatus, PlantCategory } from "@agnesflora/shared-types";

export const PLATFORM_IDENTITY = {
  name: "AgnesFlora",
  institution: "St. Agnes College (Autonomous)",
  location: "Mangaluru, Karnataka, India",
  tagline: "Digital Botanical Garden & Living Herbarium",
  androidApplicationId: "in.edu.stagnes.agnesflora",
} as const;

export const APP_ROLES: readonly AppRole[] = ["STUDENT", "TEACHER", "SUPER_ADMIN"] as const;

export const ROLE_LABELS: Record<AppRole, string> = {
  STUDENT: "Student Contributor",
  TEACHER: "Faculty Reviewer",
  SUPER_ADMIN: "Super Administrator",
};

export const PLANT_CATEGORIES: readonly PlantCategory[] = [
  "TREE",
  "SHRUB",
  "HERB",
  "CLIMBER",
  "CREEPER",
  "FERN",
  "PALM",
  "AQUATIC",
  "SUCCULENT",
  "ORCHID",
  "GRASS",
  "MEDICINAL",
  "ORNAMENTAL",
  "OTHER",
] as const;

export const PLANT_CATEGORY_LABELS: Record<PlantCategory, string> = {
  TREE: "Trees",
  SHRUB: "Shrubs",
  HERB: "Herbs",
  CLIMBER: "Climbers",
  CREEPER: "Creepers",
  FERN: "Ferns",
  PALM: "Palms",
  AQUATIC: "Aquatic",
  SUCCULENT: "Succulents",
  ORCHID: "Orchids",
  GRASS: "Grasses",
  MEDICINAL: "Medicinal",
  ORNAMENTAL: "Ornamental",
  OTHER: "Other Flora",
};

export const PLANT_CATEGORY_DESCRIPTIONS: Record<PlantCategory, string> = {
  TREE: "Canopy-forming woody perennials anchoring shade, carbon storage, and campus bird habitat.",
  SHRUB: "Multi-stemmed woody plants structuring pathways, borders, and pollinator corridors.",
  HERB: "Non-woody flowering and aromatic species vital to seasonal garden biodiversity.",
  CLIMBER: "Ascending vines adapting vertical surfaces and trellises to capture sunlight.",
  CREEPER: "Low-growing groundcovers conserving soil moisture and preventing campus erosion.",
  FERN: "Spore-bearing ancient vascular plants thriving in sheltered, humid garden niches.",
  PALM: "Characteristic coastal monocots reflecting Mangaluru's tropical botanical heritage.",
  AQUATIC: "Water-adapted flora supporting wetland balance and micro-ecosystem clarity.",
  SUCCULENT: "Drought-resilient plants with water-storing tissues and sculptural forms.",
  ORCHID: "Specialized epiphytic and terrestrial blooms showcasing floral adaptation.",
  GRASS: "Ecological foundation species stabilizing lawns, embankments, and open greens.",
  MEDICINAL: "Documented ethnobotanical species studied for traditional wellness and pharmacology.",
  ORNAMENTAL: "Cultivated specimens enriching campus aesthetics alongside educational value.",
  OTHER: "Distinct botanical specimens catalogued across St. Agnes College grounds.",
};

export const PLANT_CATEGORY_SLUGS: Record<PlantCategory, string> = {
  TREE: "trees",
  SHRUB: "shrubs",
  HERB: "herbs",
  CLIMBER: "climbers",
  CREEPER: "creepers",
  FERN: "ferns",
  PALM: "palms",
  AQUATIC: "aquatic",
  SUCCULENT: "succulents",
  ORCHID: "orchids",
  GRASS: "grasses",
  MEDICINAL: "medicinal",
  ORNAMENTAL: "ornamental",
  OTHER: "other",
};

export function categoryFromSlug(slug: string): PlantCategory | null {
  const normalized = slug.trim().toLowerCase();
  for (const cat of PLANT_CATEGORIES) {
    if (PLANT_CATEGORY_SLUGS[cat] === normalized || cat.toLowerCase() === normalized) {
      return cat;
    }
  }
  return null;
}

export const CONSERVATION_STATUS_LABELS: Record<ConservationStatus, string> = {
  UNKNOWN: "Not Assessed",
  LEAST_CONCERN: "Least Concern",
  NEAR_THREATENED: "Near Threatened",
  VULNERABLE: "Vulnerable",
  ENDANGERED: "Endangered",
  CRITICALLY_ENDANGERED: "Critically Endangered",
  CULTIVATED: "Cultivated",
};

export const STORAGE_BUCKETS = {
  PLANT_IMAGES: "plant-images",
  PLANT_DRAFTS: "plant-drafts",
  APK_RELEASES: "apk-releases",
} as const;

export const API_V1_PREFIX = "/api/v1";

export const API_ENDPOINTS = {
  HEALTH: `${API_V1_PREFIX}/health`,
  HEALTH_READY: `${API_V1_PREFIX}/health/ready`,
  AUTH_ME: `${API_V1_PREFIX}/auth/me`,
  AUTH_VERIFY: `${API_V1_PREFIX}/auth/session/verify`,
  USERS_ME: `${API_V1_PREFIX}/users/me`,
  PLANTS: `${API_V1_PREFIX}/plants`,
  PLANT_CATEGORIES: `${API_V1_PREFIX}/plants/meta/categories`,
  PLANT_CATEGORIES_OVERVIEW: `${API_V1_PREFIX}/plants/meta/categories/overview`,
  PLANT_STATS: `${API_V1_PREFIX}/plants/meta/stats`,
  PLANT_SUGGESTIONS: `${API_V1_PREFIX}/plants/meta/suggestions`,
  PLANT_FILTERS: `${API_V1_PREFIX}/plants/meta/filters`,
  PLANT_FEATURED: `${API_V1_PREFIX}/plants/meta/featured`,
  PLANT_OF_THE_DAY: `${API_V1_PREFIX}/plants/meta/plant-of-the-day`,
  PLANT_HOMEPAGE: `${API_V1_PREFIX}/plants/meta/homepage`,
  CAMPUS_LOCATIONS: `${API_V1_PREFIX}/plants/meta/locations`,
  QR_RESOLVE: (code: string) => `${API_V1_PREFIX}/qr/${encodeURIComponent(code)}`,
  TEACHERS_CONTEXT: `${API_V1_PREFIX}/teachers/context`,
  ADMIN_ROLES: `${API_V1_PREFIX}/admin/roles`,
  ADMIN_SETTINGS: `${API_V1_PREFIX}/admin/settings`,
  ADMIN_AUDIT_LOGS: `${API_V1_PREFIX}/admin/audit-logs`,
  ADMIN_CACHE_INVALIDATE: `${API_V1_PREFIX}/admin/cache/invalidate-public`,
  ANALYTICS_STATUS: `${API_V1_PREFIX}/analytics/status`,
  NOTIFICATIONS: `${API_V1_PREFIX}/notifications`,
  APP_UPDATE_CHECK: `${API_V1_PREFIX}/app-updates/check`,
  APP_RELEASES: `${API_V1_PREFIX}/app-updates/releases`,
  STUDENT_DASHBOARD: `${API_V1_PREFIX}/student/dashboard`,
  STUDENT_PLANTS: `${API_V1_PREFIX}/student/plants`,
  STUDENT_PLANT_DETAIL: (id: string) => `${API_V1_PREFIX}/student/plants/${encodeURIComponent(id)}`,
  STUDENT_PLANT_SUBMIT: (id: string) =>
    `${API_V1_PREFIX}/student/plants/${encodeURIComponent(id)}/submit`,
  STUDENT_PLANT_RESUBMIT: (id: string) =>
    `${API_V1_PREFIX}/student/plants/${encodeURIComponent(id)}/resubmit`,
  STUDENT_PLANT_IMAGES: (id: string) =>
    `${API_V1_PREFIX}/student/plants/${encodeURIComponent(id)}/images`,
  STUDENT_PLANT_IMAGE_DELETE: (id: string, imageId: string) =>
    `${API_V1_PREFIX}/student/plants/${encodeURIComponent(id)}/images/${encodeURIComponent(imageId)}`,
  STUDENT_PLANT_HISTORY: (id: string) =>
    `${API_V1_PREFIX}/student/plants/${encodeURIComponent(id)}/history`,
  TEACHER_DASHBOARD: `${API_V1_PREFIX}/teacher/dashboard`,
  TEACHER_SUBMISSIONS: `${API_V1_PREFIX}/teacher/submissions`,
  TEACHER_SUBMISSION_DETAIL: (id: string) =>
    `${API_V1_PREFIX}/teacher/submissions/${encodeURIComponent(id)}`,
  TEACHER_SUBMISSION_APPROVE: (id: string) =>
    `${API_V1_PREFIX}/teacher/submissions/${encodeURIComponent(id)}/approve`,
  TEACHER_SUBMISSION_REJECT: (id: string) =>
    `${API_V1_PREFIX}/teacher/submissions/${encodeURIComponent(id)}/reject`,
  TEACHER_SUBMISSION_CORRECTIONS: (id: string) =>
    `${API_V1_PREFIX}/teacher/submissions/${encodeURIComponent(id)}/request-corrections`,
  TEACHER_SUBMISSION_CHECKLIST: (id: string) =>
    `${API_V1_PREFIX}/teacher/submissions/${encodeURIComponent(id)}/verify-checklist`,
  TEACHER_PLANTS: `${API_V1_PREFIX}/teacher/plants`,
  TEACHER_PLANT_DETAIL: (id: string) => `${API_V1_PREFIX}/teacher/plants/${encodeURIComponent(id)}`,
  TEACHER_PLANT_REVERIFY: (id: string) =>
    `${API_V1_PREFIX}/teacher/plants/${encodeURIComponent(id)}/reverify`,
  TEACHER_STUDENTS: `${API_V1_PREFIX}/teacher/students`,
  TEACHER_STUDENT_CONTRIBUTIONS: (id: string) =>
    `${API_V1_PREFIX}/teacher/students/${encodeURIComponent(id)}/contributions`,
  TEACHER_ACTIVITY: `${API_V1_PREFIX}/teacher/activity`,
  TEACHER_NOTIFICATIONS: `${API_V1_PREFIX}/teacher/notifications`,
  TEACHER_NOTIFICATION_READ: (id: string) =>
    `${API_V1_PREFIX}/teacher/notifications/${encodeURIComponent(id)}/read`,
  ADMIN_DASHBOARD: `${API_V1_PREFIX}/admin/dashboard`,
  ADMIN_USERS: `${API_V1_PREFIX}/admin/users`,
  ADMIN_USER_DETAIL: (id: string) => `${API_V1_PREFIX}/admin/users/${encodeURIComponent(id)}`,
  ADMIN_USER_ACTIVATE: (id: string) =>
    `${API_V1_PREFIX}/admin/users/${encodeURIComponent(id)}/activate`,
  ADMIN_USER_DEACTIVATE: (id: string) =>
    `${API_V1_PREFIX}/admin/users/${encodeURIComponent(id)}/deactivate`,
  ADMIN_USER_SUSPEND: (id: string) =>
    `${API_V1_PREFIX}/admin/users/${encodeURIComponent(id)}/suspend`,
  ADMIN_USER_CHANGE_ROLE: (id: string) =>
    `${API_V1_PREFIX}/admin/users/${encodeURIComponent(id)}/change-role`,
  ADMIN_TEACHERS: `${API_V1_PREFIX}/admin/teachers`,
  ADMIN_STUDENTS: `${API_V1_PREFIX}/admin/students`,
  ADMIN_PERMISSIONS: `${API_V1_PREFIX}/admin/permissions`,
  ADMIN_PLANTS: `${API_V1_PREFIX}/admin/plants`,
  ADMIN_PLANT_DETAIL: (id: string) => `${API_V1_PREFIX}/admin/plants/${encodeURIComponent(id)}`,
  ADMIN_PLANT_ARCHIVE: (id: string) =>
    `${API_V1_PREFIX}/admin/plants/${encodeURIComponent(id)}/archive`,
  ADMIN_PLANT_RESTORE: (id: string) =>
    `${API_V1_PREFIX}/admin/plants/${encodeURIComponent(id)}/restore`,
  ADMIN_CATEGORIES: `${API_V1_PREFIX}/admin/categories`,
  ADMIN_CATEGORY_DETAIL: (id: string) =>
    `${API_V1_PREFIX}/admin/categories/${encodeURIComponent(id)}`,
  ADMIN_TAXONOMY: `${API_V1_PREFIX}/admin/taxonomy`,
  ADMIN_TAXONOMY_DETAIL: (id: string) =>
    `${API_V1_PREFIX}/admin/taxonomy/${encodeURIComponent(id)}`,
  ADMIN_WEBSITE_CONFIG: `${API_V1_PREFIX}/admin/website-config`,
  ADMIN_ANALYTICS: `${API_V1_PREFIX}/admin/analytics`,
  ADMIN_SYSTEM_HEALTH: `${API_V1_PREFIX}/admin/system-health`,
  ADMIN_NOTIFICATIONS: `${API_V1_PREFIX}/admin/notifications`,
  ADMIN_NOTIFICATION_READ: (id: string) =>
    `${API_V1_PREFIX}/admin/notifications/${encodeURIComponent(id)}/read`,
  ADMIN_AUDIT_EXPORT_CSV: `${API_V1_PREFIX}/admin/audit-logs/export.csv`,
  ADMIN_ANALYTICS_EXPORT_CSV: `${API_V1_PREFIX}/admin/analytics/export.csv`,
  PUBLIC_SITE_CONFIG: `${API_V1_PREFIX}/plants/meta/site-config`,
  QR_PLANT_GET: (plantId: string) => `${API_V1_PREFIX}/qr/plants/${encodeURIComponent(plantId)}`,
  QR_PLANT_GENERATE: (plantId: string) =>
    `${API_V1_PREFIX}/qr/plants/${encodeURIComponent(plantId)}/generate`,
  QR_PLANT_DOWNLOAD: (plantId: string) =>
    `${API_V1_PREFIX}/qr/plants/${encodeURIComponent(plantId)}/download`,
  QR_PLANT_LABEL: (plantId: string) =>
    `${API_V1_PREFIX}/qr/plants/${encodeURIComponent(plantId)}/label`,
  QR_PLANT_DISABLE: (plantId: string) =>
    `${API_V1_PREFIX}/qr/plants/${encodeURIComponent(plantId)}/disable`,
  QR_PLANT_RESTORE: (plantId: string) =>
    `${API_V1_PREFIX}/qr/plants/${encodeURIComponent(plantId)}/restore`,
  QR_BULK_GENERATE: `${API_V1_PREFIX}/qr/bulk/generate`,
  QR_BULK_EXPORT: `${API_V1_PREFIX}/qr/bulk/export`,
  QR_BULK_EXPORT_ASYNC: `${API_V1_PREFIX}/qr/bulk/export-async`,
  QR_BULK_STATUS: (exportId: string) =>
    `${API_V1_PREFIX}/qr/bulk/${encodeURIComponent(exportId)}/status`,
  QR_ANALYTICS_OVERVIEW: `${API_V1_PREFIX}/qr/analytics/overview`,
  QR_ANALYTICS_PLANTS: `${API_V1_PREFIX}/qr/analytics/plants`,
  QR_ANALYTICS_HISTORY: `${API_V1_PREFIX}/qr/analytics/history`,
  QR_ANALYTICS_HISTORY_CSV: `${API_V1_PREFIX}/qr/analytics/history/export.csv`,
  QR_PUBLIC_RESOLVE: (code: string) => `${API_V1_PREFIX}/qr/public/${encodeURIComponent(code)}`,
  QR_PUBLIC_SCAN: (code: string) => `${API_V1_PREFIX}/qr/public/${encodeURIComponent(code)}/scan`,
  PUBLIC_PLANT_BY_CODE: (code: string) => `${API_V1_PREFIX}/public/plants/${encodeURIComponent(code)}`,
  PUBLIC_PLANT_RELATED: (code: string) =>
    `${API_V1_PREFIX}/public/plants/${encodeURIComponent(code)}/related`,
  PUBLIC_PLANT_GALLERY: (code: string) =>
    `${API_V1_PREFIX}/public/plants/${encodeURIComponent(code)}/gallery`,
  PUBLIC_PLANT_SEARCH: `${API_V1_PREFIX}/public/plants/search`,
  PUBLIC_PLANT_PREVIEW: (code: string) =>
    `${API_V1_PREFIX}/public/plants/${encodeURIComponent(code)}/preview`,
  PUBLIC_FAMILIES: `${API_V1_PREFIX}/public/families`,
  PUBLIC_FAMILY_DETAIL: (slug: string) => `${API_V1_PREFIX}/public/families/${encodeURIComponent(slug)}`,
  PUBLIC_COLLECTIONS: `${API_V1_PREFIX}/public/collections`,
  PUBLIC_COLLECTION_DETAIL: (slug: string) =>
    `${API_V1_PREFIX}/public/collections/${encodeURIComponent(slug)}`,
  PUBLIC_GLOSSARY: `${API_V1_PREFIX}/public/glossary`,
  PUBLIC_GLOSSARY_TERM: (slug: string) =>
    `${API_V1_PREFIX}/public/glossary/${encodeURIComponent(slug)}`,
  PUBLIC_MAP_PLANTS: `${API_V1_PREFIX}/public/map/plants`,
  ADMIN_GLOSSARY: `${API_V1_PREFIX}/admin/glossary`,
  ADMIN_GLOSSARY_DETAIL: (id: string) => `${API_V1_PREFIX}/admin/glossary/${encodeURIComponent(id)}`,
  PUBLIC_AI_IDENTIFY: `${API_V1_PREFIX}/public/ai/identify`,
  PUBLIC_AI_IDENTIFY_FEEDBACK: (requestId: string) =>
    `${API_V1_PREFIX}/public/ai/identify/${encodeURIComponent(requestId)}/feedback`,
  PUBLIC_AI_SEARCH: `${API_V1_PREFIX}/public/ai/search`,
  PUBLIC_AI_ASK: `${API_V1_PREFIX}/public/ai/ask`,
  PUBLIC_AI_RECOMMENDATIONS: `${API_V1_PREFIX}/public/ai/recommendations`,
  PUBLIC_AI_RECOMMENDATIONS_PLANT: (code: string) =>
    `${API_V1_PREFIX}/public/ai/recommendations/plants/${encodeURIComponent(code)}`,
  PUBLIC_AI_STATUS: `${API_V1_PREFIX}/public/ai/status`,
  STUDENT_AI_IDENTIFY: `${API_V1_PREFIX}/student/ai/identify`,
  STUDENT_AI_IMAGE_QUALITY: `${API_V1_PREFIX}/student/ai/image-quality`,
  TEACHER_AI_ASSISTANCE: `${API_V1_PREFIX}/teacher/ai/verification-assistance`,
  ADMIN_AI_ANALYTICS: `${API_V1_PREFIX}/admin/ai/analytics`,
  ADMIN_AI_DATA_QUALITY: `${API_V1_PREFIX}/admin/ai/data-quality`,
  ADMIN_AI_DATA_QUALITY_RESOLVE: (id: string) =>
    `${API_V1_PREFIX}/admin/ai/data-quality/${encodeURIComponent(id)}/resolve`,
  ADMIN_AI_MODELS: `${API_V1_PREFIX}/admin/ai/models`,
  PUBLIC_SYSTEM_STATUS: `${API_V1_PREFIX}/public/system-status`,
  ADMIN_MAINTENANCE: `${API_V1_PREFIX}/admin/maintenance`,
  ADMIN_APP_RELEASES: `${API_V1_PREFIX}/admin/app-releases`,
  ADMIN_APP_RELEASE_PUBLISH: (id: string) =>
    `${API_V1_PREFIX}/admin/app-releases/${encodeURIComponent(id)}/publish`,
  ADMIN_APP_RELEASE_WITHDRAW: (id: string) =>
    `${API_V1_PREFIX}/admin/app-releases/${encodeURIComponent(id)}/withdraw`,
  ADMIN_SECURITY_EVENTS: `${API_V1_PREFIX}/admin/security/events`,
  ADMIN_SECURITY_ALERTS: `${API_V1_PREFIX}/admin/security/alerts`,
  ADMIN_SECURITY_ALERT_ACK: (id: string) =>
    `${API_V1_PREFIX}/admin/security/alerts/${encodeURIComponent(id)}/acknowledge`,
  ADMIN_SECURITY_OVERVIEW: `${API_V1_PREFIX}/admin/security/overview`,
  ADMIN_SECURITY_METRICS: `${API_V1_PREFIX}/admin/security/metrics`,
  ADMIN_SECURITY_INCIDENTS: `${API_V1_PREFIX}/admin/security/incidents`,
  ADMIN_SECURITY_INCIDENT_DETAIL: (id: string) =>
    `${API_V1_PREFIX}/admin/security/incidents/${encodeURIComponent(id)}`,
  ADMIN_SECURITY_INCIDENT_ACK: (id: string) =>
    `${API_V1_PREFIX}/admin/security/incidents/${encodeURIComponent(id)}/acknowledge`,
  ADMIN_SECURITY_INCIDENT_RESOLVE: (id: string) =>
    `${API_V1_PREFIX}/admin/security/incidents/${encodeURIComponent(id)}/resolve`,
  ADMIN_SECURITY_INCIDENT_REOPEN: (id: string) =>
    `${API_V1_PREFIX}/admin/security/incidents/${encodeURIComponent(id)}/reopen`,
  ADMIN_SECURITY_BLOCKED_IPS: `${API_V1_PREFIX}/admin/security/blocked-ips`,
  ADMIN_SECURITY_BLOCKED_IP_DETAIL: (id: string) =>
    `${API_V1_PREFIX}/admin/security/blocked-ips/${encodeURIComponent(id)}`,
  ADMIN_SECURITY_LOAD_TESTS: `${API_V1_PREFIX}/admin/security/load-tests`,
  ADMIN_SECURITY_LOAD_TEST_ENVIRONMENTS: `${API_V1_PREFIX}/admin/security/environments`,
  ADMIN_SECURITY_LOAD_TEST_WORKER_STATUS: `${API_V1_PREFIX}/admin/security/worker-status`,
  ADMIN_SECURITY_LOAD_TEST_HISTORY: `${API_V1_PREFIX}/admin/security/history`,
  ADMIN_SECURITY_LOAD_TEST_DETAIL: (id: string) =>
    `${API_V1_PREFIX}/admin/security/load-tests/${encodeURIComponent(id)}`,
  ADMIN_SECURITY_LOAD_TEST_CANCEL: (id: string) =>
    `${API_V1_PREFIX}/admin/security/load-tests/${encodeURIComponent(id)}/cancel`,
  ADMIN_SECURITY_LOAD_TEST_RESULTS: (id: string) =>
    `${API_V1_PREFIX}/admin/security/load-tests/${encodeURIComponent(id)}/results`,
  ADMIN_SECURITY_LOAD_TEST_LOGS: (id: string) =>
    `${API_V1_PREFIX}/admin/security/load-tests/${encodeURIComponent(id)}/logs`,
  ADMIN_BACKUPS: `${API_V1_PREFIX}/admin/backups`,
  ADMIN_SCHEDULED_JOBS: `${API_V1_PREFIX}/admin/scheduled-jobs`,
  NOTIFICATIONS_UNREAD_COUNT: `${API_V1_PREFIX}/notifications/unread-count`,
  NOTIFICATIONS_READ_ALL: `${API_V1_PREFIX}/notifications/read-all`,
} as const;

export const BOTANICAL_CHECKLIST_ITEMS = [
  { key: "common_name_appropriate", label: "Common name is appropriate" },
  { key: "scientific_name_correct", label: "Scientific name is correct" },
  { key: "taxonomy_consistent", label: "Taxonomy is consistent" },
  { key: "regional_names_reasonable", label: "Regional names are reasonable" },
  { key: "photos_match_id", label: "Plant photographs match the identification" },
  { key: "description_adequate", label: "Botanical description is adequate" },
  { key: "habitat_reasonable", label: "Habitat information is reasonable" },
  { key: "uses_documented", label: "Plant uses are appropriately documented" },
  { key: "location_clear", label: "Campus location is clear" },
  { key: "duplicates_checked", label: "Duplicate plant records have been checked" },
] as const;

export const REJECTION_REASON_CATEGORIES = [
  { value: "INCORRECT_IDENTIFICATION", label: "Incorrect plant identification" },
  { value: "INCORRECT_TAXONOMY", label: "Incorrect scientific classification" },
  { value: "DUPLICATE_RECORD", label: "Duplicate plant record" },
  { value: "INSUFFICIENT_PHOTOS", label: "Insufficient photographs" },
  { value: "INCOMPLETE_INFORMATION", label: "Incomplete information" },
  { value: "INCORRECT_LOCATION", label: "Incorrect campus location" },
  { value: "UNSUPPORTED_CLAIMS", label: "Unsupported botanical claims" },
  { value: "OTHER", label: "Other" },
] as const;

export const SUBMISSION_IMAGE_TYPES = [
  { value: "WHOLE_PLANT", label: "Whole Plant" },
  { value: "LEAVES", label: "Leaves" },
  { value: "FLOWERS", label: "Flowers" },
  { value: "FRUITS", label: "Fruits" },
  { value: "STEM_OR_BARK", label: "Stem or Bark" },
  { value: "OTHER", label: "Other" },
] as const;

export const MEDICINAL_DISCLAIMER =
  "Educational Disclaimer: Medicinal plant information recorded here is strictly for botanical and educational reference and must never be treated as medical advice or used for self-medication.";

export const CACHE_TTLS_SECONDS = {
  HOMEPAGE: 300,
  PLANTS_LIST: 180,
  PLANT_DETAIL: 600,
  CATEGORIES: 600,
  STATS: 300,
  SUGGESTIONS: 120,
  FEATURED: 600,
  LOCATIONS: 600,
  QR_RESOLUTION: 300,
  OFFLINE_CATALOG_MS: 24 * 60 * 60 * 1000,
} as const;

/** Shared AgnesFlora Botanical Design Tokens (Light & Dark Themes) */
export const DESIGN_TOKENS = {
  brand: {
    forest: "#0D3B2E",
    forestDeep: "#08271E",
    emerald: "#1B6B4F",
    emeraldBright: "#268A66",
    sage: "#7FA18C",
    sageSoft: "#C9DACF",
    ivory: "#F8F6F0",
    ivoryWarm: "#EFECE2",
    moss: "#41634E",
    goldAccent: "#B79B5B",
  },
  light: {
    background: "#F8F6F0",
    surface: "#FFFFFF",
    surfaceGlass: "rgba(255, 255, 255, 0.72)",
    surfaceElevated: "#EFECE2",
    border: "rgba(13, 59, 46, 0.14)",
    textPrimary: "#0D241C",
    textSecondary: "#3B594D",
    textMuted: "#60786D",
    accent: "#1B6B4F",
    accentHover: "#0D3B2E",
    accentForeground: "#F8F6F0",
    danger: "#A63A3A",
    warning: "#9C6E19",
    success: "#1B6B4F",
  },
  dark: {
    background: "#071712",
    surface: "#0C221B",
    surfaceGlass: "rgba(12, 34, 27, 0.72)",
    surfaceElevated: "#122F25",
    border: "rgba(201, 218, 207, 0.16)",
    textPrimary: "#F4F1E8",
    textSecondary: "#C9DACF",
    textMuted: "#8AA396",
    accent: "#3CA37A",
    accentHover: "#56BA92",
    accentForeground: "#06140F",
    danger: "#E06D6D",
    warning: "#D9A441",
    success: "#3CA37A",
  },
  typography: {
    displayFont: "Cormorant Garamond, Georgia, serif",
    bodyFont: "Plus Jakarta Sans, system-ui, sans-serif",
    monoFont: "JetBrains Mono, monospace",
  },
  radii: {
    sm: 8,
    md: 14,
    lg: 22,
    pill: 999,
  },
  motion: {
    durationFastMs: 180,
    durationBaseMs: 360,
    durationSlowMs: 650,
    easingStandard: [0.22, 1, 0.36, 1] as const,
  },
} as const;
