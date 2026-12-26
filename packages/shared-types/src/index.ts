export type AppRole = "STUDENT" | "TEACHER" | "SUPER_ADMIN";

export type PlantApprovalStatus =
  | "DRAFT"
  | "PENDING_REVIEW"
  | "REVISION_REQUESTED"
  | "APPROVED"
  | "REJECTED"
  | "ARCHIVED";

export type PlantCategory =
  | "TREE"
  | "SHRUB"
  | "HERB"
  | "CLIMBER"
  | "CREEPER"
  | "FERN"
  | "PALM"
  | "AQUATIC"
  | "SUCCULENT"
  | "ORCHID"
  | "GRASS"
  | "MEDICINAL"
  | "ORNAMENTAL"
  | "OTHER";

export type ConservationStatus =
  | "UNKNOWN"
  | "LEAST_CONCERN"
  | "NEAR_THREATENED"
  | "VULNERABLE"
  | "ENDANGERED"
  | "CRITICALLY_ENDANGERED"
  | "CULTIVATED";

export type ReleaseChannel = "internal" | "staging" | "production";
export type ReleaseStatus = "DRAFT" | "TESTING" | "PUBLISHED" | "DEPRECATED" | "REVOKED";
export type NotificationType =
  | "SYSTEM"
  | "SUBMISSION_STATUS"
  | "REVIEW_ASSIGNED"
  | "PLANT_PUBLISHED"
  | "APP_UPDATE"
  | "SECURITY";

export interface ResponseMeta {
  request_id: string;
  timestamp: string;
  cached: boolean;
  extra?: Record<string, unknown> | null;
}

export interface PaginationMeta {
  page: number;
  page_size: number;
  total_items: number;
  total_pages: number;
  has_next: boolean;
  has_previous: boolean;
}

export interface APIResponse<T> {
  success: true;
  data: T;
  meta: ResponseMeta;
}

export interface PaginatedResponse<T> {
  success: true;
  data: T[];
  pagination: PaginationMeta;
  meta: ResponseMeta;
}

export interface APIErrorDetail {
  code: string;
  message: string;
  details?: unknown;
}

export interface APIErrorResponse {
  success: false;
  error: APIErrorDetail;
  meta: ResponseMeta;
}

export interface NotificationPreferences {
  push_enabled: boolean;
  submission_updates: boolean;
  app_updates: boolean;
  announcements: boolean;
}

export type ThemePreference = "system" | "light" | "dark";

export interface UserProfile {
  user_id: string;
  email: string;
  full_name: string;
  role: AppRole;
  department_code?: string | null;
  register_number?: string | null;
  phone?: string | null;
  avatar_storage_path?: string | null;
  avatar_url?: string | null;
  academic_year?: string | null;
  designation?: string | null;
  theme_preference?: ThemePreference;
  notification_preferences?: NotificationPreferences;
  is_active: boolean;
}

export interface PlantImagePublic {
  id: string;
  storage_bucket: string;
  storage_path: string;
  public_url?: string | null;
  alt_text: string;
  caption?: string | null;
  is_primary: boolean;
  sort_order: number;
}

export interface PlantLocationPublic {
  id: string;
  zone_code: string;
  zone_name: string;
  building_or_block?: string | null;
  latitude?: number | null;
  longitude?: number | null;
}

export interface PlantTaxonomyPublic {
  id: string;
  kingdom?: string | null;
  phylum?: string | null;
  class_name?: string | null;
  order_name?: string | null;
  family: string;
  genus: string;
  species: string;
  scientific_name: string;
  author_citation?: string | null;
}

export type PlantSortOption =
  | "name_asc"
  | "name_desc"
  | "scientific_asc"
  | "newest"
  | "featured";

export interface PublicPlantSummary {
  id: string;
  accession_code: string;
  slug: string;
  common_name: string;
  local_name?: string | null;
  scientific_name: string;
  category: PlantCategory;
  conservation_status: ConservationStatus;
  summary?: string | null;
  primary_image_url?: string | null;
  location_name?: string | null;
  location_code?: string | null;
  family?: string | null;
  is_native?: boolean | null;
  is_flowering?: boolean | null;
  habitat?: string | null;
  uses_tags?: string[];
  is_featured?: boolean;
}

export interface PublicPlantDetail extends PublicPlantSummary {
  description?: string | null;
  morphological_notes?: string | null;
  ecological_notes?: string | null;
  medicinal_uses?: string | null;
  native_region?: string | null;
  distribution?: string | null;
  blooming_season?: string | null;
  planted_year?: number | null;
  latitude?: number | null;
  longitude?: number | null;
  taxonomy?: PlantTaxonomyPublic | null;
  location?: PlantLocationPublic | null;
  images: PlantImagePublic[];
  qr_code?: string | null;
  related_plants?: PublicPlantSummary[];
  updated_at?: string | null;
}

export interface BiodiversityStats {
  total_plants: number;
  total_families: number;
  total_genera: number;
  active_categories: number;
  native_species: number;
  flowering_species: number;
  campus_zones: number;
}

export interface CategoryOverview {
  category: PlantCategory;
  slug: string;
  label: string;
  plant_count: number;
  sample_image_url?: string | null;
}

export interface PlantSuggestion {
  slug: string;
  common_name: string;
  scientific_name: string;
  local_name?: string | null;
  family?: string | null;
  category: PlantCategory;
  match_type: "common_name" | "scientific_name" | "local_name" | "family" | "fuzzy";
}

export interface CampusZoneOverview {
  id: string;
  zone_code: string;
  zone_name: string;
  building_or_block?: string | null;
  description?: string | null;
  latitude?: number | null;
  longitude?: number | null;
  altitude_m?: number | null;
  plant_count: number;
}

export interface PlantFilterOptions {
  categories: PlantCategory[];
  families: string[];
  habitats: string[];
  uses: string[];
  locations: Array<{ zone_code: string; zone_name: string }>;
}

export interface HomepagePayload {
  stats: BiodiversityStats;
  categories: CategoryOverview[];
  featured_plants: PublicPlantSummary[];
  plant_of_the_day?: PublicPlantSummary | null;
  campus_zones: CampusZoneOverview[];
  has_published_plants: boolean;
}

export interface QRResolutionResponse {
  code: string;
  target_path: string;
  label_title?: string | null;
  plant: PublicPlantDetail;
}

export interface NotificationItem {
  id: string;
  type: NotificationType;
  title: string;
  body: string;
  data: Record<string, unknown>;
  is_read: boolean;
  read_at?: string | null;
  created_at: string;
}

export interface AppReleaseSummary {
  id: string;
  channel: ReleaseChannel;
  version_name: string;
  version_code: number;
  release_notes: string;
  min_supported_version_code: number;
  is_mandatory: boolean;
  file_size_bytes?: number | null;
  sha256_checksum: string;
  status: ReleaseStatus;
  published_at?: string | null;
}

export interface AppUpdateCheckResponse {
  channel: ReleaseChannel;
  current_version_code: number;
  update_available: boolean;
  is_mandatory: boolean;
  latest_release?: AppReleaseSummary | null;
  download_url?: string | null;
  download_url_expires_in_seconds?: number | null;
}

export interface HealthReadinessData {
  status: "ready" | "degraded" | "unconfigured";
  environment: string;
  dependencies: {
    supabase_postgresql: { status: string; admin_configured?: boolean; detail?: string };
    upstash_redis: { status: string; latency_ms?: number; detail?: string };
  };
}

/** Offline sync queue structures shared across SQLite (mobile) and IndexedDB (web). */
export type SyncItemStatus = "PENDING" | "UPLOADING" | "RETRY_WAIT" | "SYNCED" | "FAILED";

export type SubmissionImageType =
  | "WHOLE_PLANT"
  | "LEAVES"
  | "FLOWERS"
  | "FRUITS"
  | "STEM_OR_BARK"
  | "OTHER";

export type StudentSubmissionStatus = "DRAFT" | "PENDING_REVIEW" | "APPROVED" | "REJECTED";

export interface PlantSubmissionPayload {
  // Step 1: Basic Identification
  common_name: string;
  scientific_name: string;
  kannada_name?: string;
  malayalam_name?: string;
  hindi_name?: string;
  other_names?: string;
  category?: PlantCategory;
  growth_type?: string;
  // Step 2: Botanical Classification
  kingdom?: string;
  division?: string;
  class_name?: string;
  order_name?: string;
  family?: string;
  genus?: string;
  species?: string;
  // Step 3: Botanical Description
  general_description?: string;
  leaf_characteristics?: string;
  flower_characteristics?: string;
  fruit_characteristics?: string;
  stem_characteristics?: string;
  root_characteristics?: string;
  flowering_season?: string;
  special_characteristics?: string;
  // Step 4: Habitat & Growing Conditions
  habitat?: string;
  native_region?: string;
  origin_type?: "NATIVE" | "EXOTIC" | "UNKNOWN";
  sunlight_requirements?: string;
  watering_requirements?: string;
  soil_type?: string;
  growing_conditions?: string;
  conservation_status?: ConservationStatus;
  // Step 5: Uses & Importance
  medicinal_uses?: string;
  ornamental_uses?: string;
  culinary_uses?: string;
  ecological_importance?: string;
  other_uses?: string;
  interesting_facts?: string;
  toxicity_info?: string;
  // Step 6: Campus Location
  college_block?: string;
  garden_area?: string;
  location_description?: string;
  latitude?: number | null;
  longitude?: number | null;
}

export interface SubmissionImageRecord {
  id: string;
  submission_id: string;
  storage_bucket: string;
  storage_path: string;
  signed_url?: string | null;
  original_filename?: string | null;
  mime_type: "image/jpeg" | "image/png" | "image/webp";
  file_size_bytes: number;
  image_type: SubmissionImageType;
  caption?: string | null;
  sort_order: number;
  created_at: string;
}

export interface StudentPlantSummary {
  id: string;
  plant_id?: string | null;
  submission_code: string;
  client_draft_id?: string | null;
  common_name: string;
  scientific_name: string;
  category: PlantCategory;
  status: PlantApprovalStatus;
  thumbnail_url?: string | null;
  reviewer_notes?: string | null;
  rejection_reason?: string | null;
  resubmission_count: number;
  image_count: number;
  submitted_at?: string | null;
  updated_at: string;
  created_at: string;
}

export interface StudentPlantDetail extends StudentPlantSummary {
  payload: PlantSubmissionPayload;
  images: SubmissionImageRecord[];
  can_edit: boolean;
  can_delete: boolean;
  can_submit: boolean;
  can_resubmit: boolean;
}

export interface SubmissionHistoryItem {
  id: string;
  submission_id: string;
  actor_role?: AppRole | null;
  from_status?: PlantApprovalStatus | null;
  to_status: PlantApprovalStatus;
  action: string;
  notes?: string | null;
  created_at: string;
}

export interface StudentDashboardData {
  student_name: string;
  department_code?: string | null;
  avatar_url?: string | null;
  total_contributed: number;
  draft_count: number;
  pending_review_count: number;
  approved_count: number;
  rejected_count: number;
  recent_activity: StudentPlantSummary[];
}

export type ChecklistItemStatus = "VERIFIED" | "NEEDS_CORRECTION" | "NOT_APPLICABLE";

export type RejectionReasonCategory =
  | "INCORRECT_IDENTIFICATION"
  | "INCORRECT_TAXONOMY"
  | "DUPLICATE_RECORD"
  | "INSUFFICIENT_PHOTOS"
  | "INCOMPLETE_INFORMATION"
  | "INCORRECT_LOCATION"
  | "UNSUPPORTED_CLAIMS"
  | "OTHER";

export interface ChecklistItemRecord {
  item_key: string;
  status: ChecklistItemStatus;
  comment?: string | null;
}

export interface DuplicateCandidate {
  id: string;
  accession_code: string;
  common_name: string;
  scientific_name: string;
  family?: string | null;
  location_name?: string | null;
  status: string;
  match_reason: string;
}

export interface CorrectionRequestRecord {
  id: string;
  fields_requiring_correction: string[];
  field_feedback: Record<string, string>;
  overall_explanation: string;
  created_at: string;
}

export interface TeacherSubmissionSummary {
  id: string;
  submission_code: string;
  common_name: string;
  scientific_name: string;
  category: PlantCategory;
  status: PlantApprovalStatus;
  student_id: string;
  student_name: string;
  student_department?: string | null;
  thumbnail_url?: string | null;
  lock_version: number;
  submitted_at?: string | null;
  updated_at: string;
}

export interface TeacherSubmissionDetail extends TeacherSubmissionSummary {
  payload: PlantSubmissionPayload;
  images: SubmissionImageRecord[];
  student_register_number?: string | null;
  student_academic_year?: string | null;
  reviewer_notes?: string | null;
  rejection_reason?: string | null;
  rejection_category?: RejectionReasonCategory | null;
  checklist: ChecklistItemRecord[];
  correction_requests: CorrectionRequestRecord[];
  history: SubmissionHistoryItem[];
  duplicate_candidates: DuplicateCandidate[];
}

export interface TeacherStudentContributor {
  student_id: string;
  full_name: string;
  register_number?: string | null;
  department_code?: string | null;
  academic_year?: string | null;
  total_submissions: number;
  approved_count: number;
  pending_count: number;
  rejected_count: number;
  latest_submission_at?: string | null;
}

export interface TeacherDashboardData {
  teacher_name: string;
  department_code?: string | null;
  total_submissions: number;
  pending_verification: number;
  approved_plants: number;
  rejected_submissions: number;
  correction_requests: number;
  active_student_contributors: number;
  pending_preview: TeacherSubmissionSummary[];
  recent_activity: SubmissionHistoryItem[];
  top_contributors: TeacherStudentContributor[];
  category_counts: Array<{ category: PlantCategory; count: number }>;
}

export interface TeacherPlantSummary {
  id: string;
  accession_code: string;
  slug: string;
  common_name: string;
  scientific_name: string;
  category: PlantCategory;
  approval_status: PlantApprovalStatus;
  is_published: boolean;
  location_name?: string | null;
  updated_at: string;
}

export type AccountStatus = "ACTIVE" | "INACTIVE" | "SUSPENDED";

export interface AdminUserRecord {
  id: string;
  email: string;
  full_name: string;
  role_code: AppRole;
  department_code?: string | null;
  register_number?: string | null;
  academic_year?: string | null;
  designation?: string | null;
  account_status: AccountStatus;
  status_reason?: string | null;
  is_active: boolean;
  created_at: string;
}

export interface AdminCategoryRecord {
  id: string;
  code: string;
  slug: string;
  display_name: string;
  description?: string | null;
  icon_name?: string | null;
  display_order: number;
  is_active: boolean;
  plant_count: number;
}

export interface AdminTaxonomyRecord {
  id: string;
  kingdom: string;
  phylum?: string | null;
  class_name?: string | null;
  order_name?: string | null;
  family: string;
  genus: string;
  species: string;
  scientific_name: string;
  synonyms?: string[];
  is_active: boolean;
}

export interface WebsiteConfiguration {
  public_title: string;
  homepage_announcement?: string | null;
  about_content?: string | null;
  contact_email?: string | null;
  public_search_enabled: boolean;
  maintenance_mode: boolean;
  maintenance_message?: string | null;
}

export interface ServiceHealthItem {
  service: string;
  status: "HEALTHY" | "DEGRADED" | "UNAVAILABLE" | "UNKNOWN";
  latency_ms?: number | null;
  checked_at: string;
  detail?: string | null;
}

export interface AdminDashboardData {
  admin_name: string;
  user_stats: {
    total_users: number;
    total_students: number;
    total_teachers: number;
    active_users: number;
    inactive_users: number;
  };
  plant_stats: {
    total_plants: number;
    approved_plants: number;
    pending_submissions: number;
    rejected_submissions: number;
    archived_plants: number;
  };
  website_stats: {
    qr_scans: number;
  };
  system_summary: {
    overall_status: string;
    redis_status: string;
    database_status: string;
  };
  recent_audit_logs: Array<{
    id: string;
    action: string;
    entity_type: string;
    actor_role?: string | null;
    created_at: string;
  }>;
}

export interface AdminAnalyticsData {
  students_by_department: Array<{ label: string; count: number }>;
  plants_by_category: Array<{ label: string; count: number }>;
  plants_by_family: Array<{ label: string; count: number }>;
  native_vs_exotic: { native: number; exotic: number; unknown: number };
  submissions_by_status: Array<{ label: string; count: number }>;
  teacher_verifications: Array<{ teacher_id: string; name: string; approved: number; rejected: number }>;
}

export type QRLabelTemplate = "STANDARD" | "COMPACT" | "DETAILED" | "QR_ONLY";
export type QRErrorCorrectionLevel = "L" | "M" | "Q" | "H";
export type QRExportFormat = "PNG" | "SVG" | "PDF_INDIVIDUAL" | "PDF_A4" | "ZIP";

export interface PlantQRRecord {
  exists: boolean;
  newly_created?: boolean;
  id?: string;
  plant_id: string;
  code?: string;
  permanent_code?: string | null;
  permanent_url?: string;
  target_path?: string;
  label_title?: string | null;
  status?: "ACTIVE" | "DISABLED";
  is_active?: boolean;
  error_correction?: QRErrorCorrectionLevel;
  asset_format?: "PNG" | "SVG";
  disabled_reason?: string | null;
  created_at?: string;
  updated_at?: string;
  plant: {
    id: string;
    accession_code: string;
    permanent_code?: string | null;
    slug?: string;
    common_name: string;
    scientific_name: string;
    category: string;
    approval_status: string;
  };
}

export interface QRAnalyticsOverview {
  window_days: number;
  total_scans: number;
  scans_today: number;
  scans_this_week: number;
  scans_this_month: number;
  page_views: number;
  approximate_unique_visits: number;
  most_scanned_plants: Array<{ plant_id: string; code: string; common_name: string; scans: number }>;
  least_scanned_plants: Array<{ plant_id: string; code: string; common_name: string; scans: number }>;
  scans_by_category: Array<{ label: string; count: number }>;
  daily_series: Array<{ date: string; count: number }>;
  privacy_note: string;
}

export interface QRScanHistoryItem {
  id: string;
  plant_id: string;
  plant_code: string;
  common_name: string;
  event_type: "QR_SCAN" | "PAGE_VIEW";
  source: "WEB" | "ANDROID_APP" | "UNKNOWN";
  scanned_at: string;
}

export interface PublicQRStatusPayload {
  status: "ACTIVE" | "ARCHIVED" | "DISABLED";
  code: string;
  permanent_url?: string;
  target_path?: string;
  label_title?: string | null;
  message?: string | null;
  plant: PublicPlantDetail | { common_name: string; scientific_name: string; permanent_code: string } | null;
}

export interface GlossaryEntry {
  id: string;
  slug: string;
  term: string;
  definition: string;
  category: string;
  related_terms: string[];
  is_active?: boolean;
}

export interface FamilySummary {
  slug: string;
  family: string;
  plant_count: number;
  genera: string[];
}

export interface FamilyDetail extends FamilySummary {
  plants: PublicPlantSummary[];
}

export interface DynamicCollection {
  slug: string;
  title: string;
  description: string;
  plant_count: number;
}

export interface DynamicCollectionDetail extends DynamicCollection {
  plants: PublicPlantSummary[];
}

export interface MapPlantMarker {
  id: string;
  code: string;
  slug: string;
  common_name: string;
  scientific_name: string;
  category: string;
  latitude: number;
  longitude: number;
  zone_code?: string | null;
  zone_name?: string | null;
  building_or_block?: string | null;
  thumbnail_url?: string | null;
}

export interface PlantPreviewReport {
  id: string;
  permanent_code: string;
  common_name: string;
  scientific_name: string;
  approval_status: string;
  is_published: boolean;
  public_url_path: string;
  missing_fields: string[];
  completeness_score: number;
}

export type AIIdentificationOutcome =
  | "HIGH_CONFIDENCE"
  | "MODERATE_CONFIDENCE"
  | "LOW_CONFIDENCE"
  | "UNABLE_TO_IDENTIFY"
  | "MODEL_UNAVAILABLE"
  | "QUALITY_REJECTED"
  | "ERROR";

export interface ImageQualityReport {
  ok: boolean;
  mime_type: string;
  width: number;
  height: number;
  file_size_bytes: number;
  sharpness_score: number;
  brightness_mean: number;
  dhash?: string | null;
  warnings: Array<{ code: string; severity: "INFO" | "WARNING"; message: string }>;
}

export interface IdentificationCandidate {
  rank: number;
  scientific_name: string;
  common_name?: string | null;
  family?: string | null;
  raw_score?: number | null;
  explanation?: string | null;
  matched_plant?: {
    id: string;
    code: string;
    slug: string;
    common_name: string;
    scientific_name: string;
    is_verified_campus_record: true;
  } | null;
}

export interface IdentificationResponseData {
  request_id?: string | null;
  provider: string;
  model_configured: boolean;
  outcome: AIIdentificationOutcome;
  message: string;
  disclaimer: string;
  image_quality: ImageQualityReport;
  candidates: IdentificationCandidate[];
  processing_ms: number;
}

export interface SmartSearchResult {
  query: string;
  interpreted_filters: Record<string, string | boolean>;
  filter_explanations: string[];
  used_fallback: boolean;
  total_matches: number;
  items: PublicPlantSummary[];
}

export interface AssistantCitation {
  type: "PLANT" | "GLOSSARY" | "FAMILY";
  title: string;
  href: string;
  snippet: string;
}

export interface BotanicalAssistantAnswer {
  question: string;
  answer: string;
  mode: "GROUNDED_RETRIEVAL";
  safety_disclaimer?: string | null;
  citations: AssistantCitation[];
}

export interface DataQualityIssue {
  id: string;
  plant_id?: string | null;
  plant_code?: string | null;
  common_name?: string | null;
  issue_code: string;
  severity: "INFO" | "WARNING" | "REQUIRES_REVIEW";
  message: string;
  recommendation: string;
  status: "OPEN" | "RESOLVED" | "IGNORED";
}

export interface AdminAIAnalytics {
  collection_insights: {
    total_approved_plants: number;
    unique_families: number;
    unique_genera: number;
    missing_taxonomy: number;
    missing_photos: number;
    missing_descriptions: number;
    native_count: number;
    exotic_count: number;
  };
  ai_usage_insights: {
    provider: string;
    model_configured: boolean;
    total_requests: number;
    high_or_moderate: number;
    low_confidence: number;
    model_unavailable: number;
    errors: number;
    avg_processing_ms: number;
  };
  search_insights: {
    total_queries: number;
    zero_match_queries: number;
    top_zero_matches: Array<{ query: string; count: number }>;
  };
  open_data_quality_issues: number;
}

export interface OfflinePlantDraft {
  client_draft_id: string;
  owner_id: string;
  payload: Record<string, unknown>;
  sync_status: SyncItemStatus;
  retry_count: number;
  last_error?: string | null;
  updated_at: string;
}

export interface PendingUploadItem {
  id: string;
  draft_id: string;
  local_uri: string;
  mime_type: string;
  file_size_bytes: number;
  target_bucket: "plant-drafts" | "plant-images";
  target_path: string;
  status: SyncItemStatus;
  retry_count: number;
  next_retry_at?: string | null;
  last_error?: string | null;
  created_at: string;
}
