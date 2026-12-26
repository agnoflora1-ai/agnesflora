import * as FileSystem from "expo-file-system";
import { API_ENDPOINTS } from "@agnesflora/constants";
import type {
  AdminAIAnalytics,
  AdminAnalyticsData,
  AdminCategoryRecord,
  AdminDashboardData,
  AdminTaxonomyRecord,
  AdminUserRecord,
  APIErrorResponse,
  APIResponse,
  AppRole,
  AppUpdateCheckResponse,
  ChecklistItemRecord,
  ConservationStatus,
  DataQualityIssue,
  GlossaryEntry,
  IdentificationResponseData,
  NotificationItem,
  NotificationPreferences,
  PaginatedResponse,
  PlantApprovalStatus,
  PlantCategory,
  PlantPreviewReport,
  PlantQRRecord,
  PlantSubmissionPayload,
  PublicPlantSummary,
  QRAnalyticsOverview,
  QRErrorCorrectionLevel,
  QRExportFormat,
  QRLabelTemplate,
  QRScanHistoryItem,
  RejectionReasonCategory,
  ServiceHealthItem,
  StudentDashboardData,
  StudentPlantDetail,
  StudentPlantSummary,
  SubmissionHistoryItem,
  SubmissionImageRecord,
  SubmissionImageType,
  TeacherDashboardData,
  TeacherPlantSummary,
  TeacherStudentContributor,
  TeacherSubmissionDetail,
  TeacherSubmissionSummary,
  ThemePreference,
  UserProfile,
  WebsiteConfiguration,
} from "@agnesflora/shared-types";
import { ENV } from "@/config/env";

export class MobileAPIError extends Error {
  status: number;
  code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

async function request<T>(
  path: string,
  options: { accessToken?: string | null; method?: string; body?: unknown } = {}
): Promise<T> {
  if (!ENV.isApiConfigured) {
    throw new MobileAPIError(
      0,
      "API_UNCONFIGURED",
      "EXPO_PUBLIC_API_BASE_URL is not configured in the app environment."
    );
  }

  const headers: Record<string, string> = {
    Accept: "application/json",
  };
  if (options.accessToken) {
    headers.Authorization = `Bearer ${options.accessToken}`;
  }
  if (options.body !== undefined) {
    headers["Content-Type"] = "application/json";
  }

  let res: Response;
  try {
    res = await fetch(`${ENV.apiBaseUrl}${path}`, {
      method: options.method ?? "GET",
      headers,
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
    });
  } catch (err) {
    throw new MobileAPIError(
      0,
      "NETWORK_ERROR",
      err instanceof Error ? `Network error: ${err.message}` : "Network connection failed."
    );
  }

  if (!res.ok) {
    let code = `HTTP_${res.status}`;
    let message = `Request failed (${res.status})`;
    try {
      const parsed = (await res.json()) as APIErrorResponse;
      if (parsed?.error) {
        code = parsed.error.code;
        message = parsed.error.message;
      }
    } catch {
      // Preserve fallback error details.
    }
    throw new MobileAPIError(res.status, code, message);
  }

  return (await res.json()) as T;
}

export function fetchVerifiedProfile(accessToken: string) {
  return request<APIResponse<UserProfile>>(API_ENDPOINTS.AUTH_ME, { accessToken });
}

export function updateMyProfile(
  accessToken: string,
  updates: {
    full_name?: string;
    phone?: string;
    academic_year?: string;
    theme_preference?: ThemePreference;
    notification_preferences?: NotificationPreferences;
  }
) {
  return request<APIResponse<UserProfile>>(API_ENDPOINTS.USERS_ME, {
    accessToken,
    method: "PATCH",
    body: updates,
  });
}

export function fetchPlantsCatalog(search?: string) {
  const qs = search?.trim() ? `?search=${encodeURIComponent(search.trim())}` : "";
  return request<PaginatedResponse<PublicPlantSummary>>(`${API_ENDPOINTS.PLANTS}${qs}`);
}

export function fetchNotifications(accessToken: string, unreadOnly = false) {
  const qs = unreadOnly ? "?unread_only=true" : "";
  return request<APIResponse<NotificationItem[]>>(`${API_ENDPOINTS.NOTIFICATIONS}${qs}`, {
    accessToken,
  });
}

export function markNotificationRead(accessToken: string, notificationId: string) {
  return request<APIResponse<{ id: string; is_read: boolean }>>(
    `${API_ENDPOINTS.NOTIFICATIONS}/${encodeURIComponent(notificationId)}/read`,
    { accessToken, method: "POST" }
  );
}

export function checkForApkUpdate(accessToken: string) {
  const params = `?channel=${encodeURIComponent(ENV.releaseChannel)}&current_version_code=${ENV.androidVersionCode}`;
  return request<APIResponse<AppUpdateCheckResponse>>(`${API_ENDPOINTS.APP_UPDATE_CHECK}${params}`, {
    accessToken,
  });
}

export function fetchAdminSettings(accessToken: string) {
  return request<APIResponse<Array<{ key: string; description: string | null }>>>(
    API_ENDPOINTS.ADMIN_SETTINGS,
    { accessToken }
  );
}

export function fetchAdminRoles(accessToken: string) {
  return request<APIResponse<Array<{ code: string; display_name: string }>>>(
    API_ENDPOINTS.ADMIN_ROLES,
    { accessToken }
  );
}

export function fetchAdminAuditLogs(accessToken: string) {
  return request<APIResponse<Array<{ id: string; action: string; entity_type: string; created_at: string }>>>(
    `${API_ENDPOINTS.ADMIN_AUDIT_LOGS}?limit=20`,
    { accessToken }
  );
}

// =============================================================================
// Phase 4 — Student Dashboard, Drafts, Submissions & Image Uploads
// =============================================================================

export function fetchStudentDashboard(accessToken: string) {
  return request<APIResponse<StudentDashboardData>>(API_ENDPOINTS.STUDENT_DASHBOARD, {
    accessToken,
  });
}

export function fetchStudentPlants(
  accessToken: string,
  params: {
    search?: string;
    status?: PlantApprovalStatus | "";
    sort?: "updated_desc" | "submitted_desc";
    page?: number;
    page_size?: number;
  } = {}
) {
  const parts: string[] = [];
  if (params.search?.trim()) parts.push(`search=${encodeURIComponent(params.search.trim())}`);
  if (params.status) parts.push(`status=${encodeURIComponent(params.status)}`);
  if (params.sort) parts.push(`sort=${encodeURIComponent(params.sort)}`);
  if (params.page) parts.push(`page=${encodeURIComponent(String(params.page))}`);
  if (params.page_size) parts.push(`page_size=${encodeURIComponent(String(params.page_size))}`);
  const q = parts.join("&");
  return request<PaginatedResponse<StudentPlantSummary>>(
    `${API_ENDPOINTS.STUDENT_PLANTS}${q ? `?${q}` : ""}`,
    { accessToken }
  );
}

export function createStudentPlantDraft(
  accessToken: string,
  payload: PlantSubmissionPayload,
  clientDraftId?: string
) {
  return request<APIResponse<StudentPlantDetail>>(API_ENDPOINTS.STUDENT_PLANTS, {
    accessToken,
    method: "POST",
    body: {
      client_draft_id: clientDraftId ?? null,
      payload,
    },
  });
}

export function fetchStudentPlantDetail(accessToken: string, plantId: string) {
  return request<APIResponse<StudentPlantDetail>>(API_ENDPOINTS.STUDENT_PLANT_DETAIL(plantId), {
    accessToken,
  });
}

export function updateStudentPlantDraft(
  accessToken: string,
  plantId: string,
  payload: PlantSubmissionPayload
) {
  return request<APIResponse<StudentPlantDetail>>(API_ENDPOINTS.STUDENT_PLANT_DETAIL(plantId), {
    accessToken,
    method: "PATCH",
    body: { payload },
  });
}

export function deleteStudentPlantDraft(accessToken: string, plantId: string) {
  return request<APIResponse<{ deleted: boolean; id: string }>>(
    API_ENDPOINTS.STUDENT_PLANT_DETAIL(plantId),
    { accessToken, method: "DELETE" }
  );
}

export function submitStudentPlant(accessToken: string, plantId: string) {
  return request<APIResponse<StudentPlantDetail>>(API_ENDPOINTS.STUDENT_PLANT_SUBMIT(plantId), {
    accessToken,
    method: "POST",
  });
}

export function resubmitStudentPlant(accessToken: string, plantId: string) {
  return request<APIResponse<StudentPlantDetail>>(API_ENDPOINTS.STUDENT_PLANT_RESUBMIT(plantId), {
    accessToken,
    method: "POST",
  });
}

export function fetchStudentPlantHistory(accessToken: string, plantId: string) {
  return request<APIResponse<SubmissionHistoryItem[]>>(
    API_ENDPOINTS.STUDENT_PLANT_HISTORY(plantId),
    { accessToken }
  );
}

export async function uploadStudentPlantImage(
  accessToken: string,
  plantId: string,
  file: {
    uri: string;
    name: string;
    mimeType: "image/jpeg" | "image/png" | "image/webp";
    imageType: SubmissionImageType;
    caption?: string;
  }
): Promise<APIResponse<SubmissionImageRecord>> {
  if (!ENV.isApiConfigured) {
    throw new MobileAPIError(0, "API_UNCONFIGURED", "Backend API URL is not configured.");
  }

  const formData = new FormData();
  // React Native multipart FormData file descriptor (streams binary without base64)
  formData.append("file", {
    uri: file.uri,
    name: file.name,
    type: file.mimeType,
  } as unknown as Blob);
  formData.append("image_type", file.imageType);
  if (file.caption?.trim()) {
    formData.append("caption", file.caption.trim());
  }

  const res = await fetch(`${ENV.apiBaseUrl}${API_ENDPOINTS.STUDENT_PLANT_IMAGES(plantId)}`, {
    method: "POST",
    headers: {
      Accept: "application/json",
      Authorization: `Bearer ${accessToken}`,
    },
    body: formData,
  });

  if (!res.ok) {
    let code = `HTTP_${res.status}`;
    let message = `Image upload failed (${res.status})`;
    try {
      const parsed = (await res.json()) as APIErrorResponse;
      if (parsed?.error) {
        code = parsed.error.code;
        message = parsed.error.message;
      }
    } catch {
      // Keep default error.
    }
    throw new MobileAPIError(res.status, code, message);
  }

  return (await res.json()) as APIResponse<SubmissionImageRecord>;
}

export function deleteStudentPlantImage(accessToken: string, plantId: string, imageId: string) {
  return request<APIResponse<{ deleted: boolean; id: string }>>(
    API_ENDPOINTS.STUDENT_PLANT_IMAGE_DELETE(plantId, imageId),
    { accessToken, method: "DELETE" }
  );
}

// =============================================================================
// Phase 5 — Teacher Verification, Approvals, Collection & Student Insights
// =============================================================================

export function fetchTeacherDashboard(accessToken: string) {
  return request<APIResponse<TeacherDashboardData>>(API_ENDPOINTS.TEACHER_DASHBOARD, {
    accessToken,
  });
}

export function fetchTeacherSubmissions(
  accessToken: string,
  params: {
    search?: string;
    status?: string;
    sort?: "newest" | "oldest" | "updated" | "alpha";
    page?: number;
  } = {}
) {
  const parts: string[] = [];
  if (params.search?.trim()) parts.push(`search=${encodeURIComponent(params.search.trim())}`);
  if (params.status) parts.push(`status=${encodeURIComponent(params.status)}`);
  if (params.sort) parts.push(`sort=${encodeURIComponent(params.sort)}`);
  if (params.page) parts.push(`page=${encodeURIComponent(String(params.page))}`);
  const q = parts.join("&");
  return request<PaginatedResponse<TeacherSubmissionSummary>>(
    `${API_ENDPOINTS.TEACHER_SUBMISSIONS}${q ? `?${q}` : ""}`,
    { accessToken }
  );
}

export function fetchTeacherSubmissionDetail(accessToken: string, submissionId: string) {
  return request<APIResponse<TeacherSubmissionDetail>>(
    API_ENDPOINTS.TEACHER_SUBMISSION_DETAIL(submissionId),
    { accessToken }
  );
}

export function saveTeacherChecklist(
  accessToken: string,
  submissionId: string,
  items: ChecklistItemRecord[]
) {
  return request<APIResponse<{ submission_id: string; items: ChecklistItemRecord[] }>>(
    API_ENDPOINTS.TEACHER_SUBMISSION_CHECKLIST(submissionId),
    { accessToken, method: "POST", body: { items } }
  );
}

export function approveTeacherSubmission(
  accessToken: string,
  submissionId: string,
  body: { expected_lock_version?: number; verification_notes?: string }
) {
  return request<
    APIResponse<{
      id: string;
      submission_code: string;
      common_name: string;
      status: string;
      approved_by_name: string;
      approved_at: string;
    }>
  >(API_ENDPOINTS.TEACHER_SUBMISSION_APPROVE(submissionId), {
    accessToken,
    method: "POST",
    body,
  });
}

export function requestTeacherCorrections(
  accessToken: string,
  submissionId: string,
  body: {
    expected_lock_version?: number;
    fields_requiring_correction: string[];
    field_feedback?: Record<string, string>;
    overall_explanation: string;
  }
) {
  return request<APIResponse<{ id: string; status: string }>>(
    API_ENDPOINTS.TEACHER_SUBMISSION_CORRECTIONS(submissionId),
    { accessToken, method: "POST", body }
  );
}

export function rejectTeacherSubmission(
  accessToken: string,
  submissionId: string,
  body: {
    expected_lock_version?: number;
    rejection_category: RejectionReasonCategory;
    written_explanation: string;
  }
) {
  return request<APIResponse<{ id: string; status: string }>>(
    API_ENDPOINTS.TEACHER_SUBMISSION_REJECT(submissionId),
    { accessToken, method: "POST", body }
  );
}

export function fetchTeacherPlants(
  accessToken: string,
  params: { search?: string; category?: PlantCategory | "" } = {}
) {
  const parts: string[] = [];
  if (params.search?.trim()) parts.push(`search=${encodeURIComponent(params.search.trim())}`);
  if (params.category) parts.push(`category=${encodeURIComponent(params.category)}`);
  const q = parts.join("&");
  return request<APIResponse<TeacherPlantSummary[]>>(
    `${API_ENDPOINTS.TEACHER_PLANTS}${q ? `?${q}` : ""}`,
    { accessToken }
  );
}

export function createTeacherPlant(
  accessToken: string,
  body: {
    common_name: string;
    scientific_name: string;
    category: PlantCategory;
    description?: string;
    habitat?: string;
  }
) {
  return request<APIResponse<TeacherPlantSummary>>(API_ENDPOINTS.TEACHER_PLANTS, {
    accessToken,
    method: "POST",
    body,
  });
}

export function updateTeacherPlant(
  accessToken: string,
  plantId: string,
  body: {
    common_name?: string;
    scientific_name?: string;
    category?: PlantCategory;
    description?: string;
    habitat?: string;
    conservation_status?: ConservationStatus;
    edit_reason?: string;
  }
) {
  return request<APIResponse<TeacherPlantSummary>>(API_ENDPOINTS.TEACHER_PLANT_DETAIL(plantId), {
    accessToken,
    method: "PATCH",
    body,
  });
}

export function syncApprovedImages(accessToken: string) {
  return request<
    APIResponse<{
      submissions_checked: number;
      promoted: number;
      skipped_already_public: number;
      failed: Array<{ submission_id: string; src_path?: string; error: string }>;
    }>
  >("/api/v1/teacher/plants/sync-approved-images", {
    accessToken,
    method: "POST",
  });
}

export function fetchTeacherStudents(accessToken: string) {
  return request<APIResponse<TeacherStudentContributor[]>>(API_ENDPOINTS.TEACHER_STUDENTS, {
    accessToken,
  });
}

export function fetchTeacherStudentContributions(accessToken: string, studentId: string) {
  return request<
    APIResponse<
      Array<{
        id: string;
        submission_code: string;
        common_name: string;
        scientific_name: string;
        status: string;
        updated_at: string;
      }>
    >
  >(API_ENDPOINTS.TEACHER_STUDENT_CONTRIBUTIONS(studentId), { accessToken });
}

// =============================================================================
// Phase 6 — Super Admin Control Centre
// =============================================================================

export function fetchAdminDashboard(accessToken: string) {
  return request<APIResponse<AdminDashboardData>>(API_ENDPOINTS.ADMIN_DASHBOARD, { accessToken });
}

export function fetchAdminUsers(
  accessToken: string,
  params: { search?: string; role?: AppRole | ""; account_status?: string } = {}
) {
  const parts: string[] = [];
  if (params.search?.trim()) parts.push(`search=${encodeURIComponent(params.search.trim())}`);
  if (params.role) parts.push(`role=${encodeURIComponent(params.role)}`);
  if (params.account_status)
    parts.push(`account_status=${encodeURIComponent(params.account_status)}`);
  const q = parts.join("&");
  return request<PaginatedResponse<AdminUserRecord>>(
    `${API_ENDPOINTS.ADMIN_USERS}${q ? `?${q}` : ""}`,
    { accessToken }
  );
}

export function createAdminUser(
  accessToken: string,
  body: {
    email: string;
    full_name: string;
    role: "STUDENT" | "TEACHER";
    department_code?: string;
    register_number?: string;
    academic_year?: string;
    designation?: string;
    initial_password?: string;
  }
) {
  return request<APIResponse<AdminUserRecord>>(API_ENDPOINTS.ADMIN_USERS, {
    accessToken,
    method: "POST",
    body,
  });
}

export function adminSetUserStatus(
  accessToken: string,
  userId: string,
  action: "activate" | "deactivate" | "suspend",
  reason?: string
) {
  const endpoint =
    action === "activate"
      ? API_ENDPOINTS.ADMIN_USER_ACTIVATE(userId)
      : action === "suspend"
        ? API_ENDPOINTS.ADMIN_USER_SUSPEND(userId)
        : API_ENDPOINTS.ADMIN_USER_DEACTIVATE(userId);
  return request<APIResponse<AdminUserRecord>>(endpoint, {
    accessToken,
    method: "POST",
    body: { reason: reason || null },
  });
}

export function adminChangeUserRole(
  accessToken: string,
  userId: string,
  body: { new_role: AppRole; reason?: string; confirm_promotion?: boolean }
) {
  return request<APIResponse<AdminUserRecord>>(API_ENDPOINTS.ADMIN_USER_CHANGE_ROLE(userId), {
    accessToken,
    method: "POST",
    body,
  });
}

export function fetchAdminPlants(
  accessToken: string,
  params: { search?: string; status?: string } = {}
) {
  const parts: string[] = [];
  if (params.search?.trim()) parts.push(`search=${encodeURIComponent(params.search.trim())}`);
  if (params.status) parts.push(`status=${encodeURIComponent(params.status)}`);
  const q = parts.join("&");
  return request<APIResponse<TeacherPlantSummary[]>>(
    `${API_ENDPOINTS.ADMIN_PLANTS}${q ? `?${q}` : ""}`,
    { accessToken }
  );
}

export function adminArchiveOrRestorePlant(
  accessToken: string,
  plantId: string,
  action: "archive" | "restore"
) {
  const ep =
    action === "archive"
      ? API_ENDPOINTS.ADMIN_PLANT_ARCHIVE(plantId)
      : API_ENDPOINTS.ADMIN_PLANT_RESTORE(plantId);
  return request<APIResponse<TeacherPlantSummary>>(ep, { accessToken, method: "POST" });
}

export function fetchAdminCategories(accessToken: string) {
  return request<APIResponse<AdminCategoryRecord[]>>(API_ENDPOINTS.ADMIN_CATEGORIES, {
    accessToken,
  });
}

export function createAdminCategory(
  accessToken: string,
  body: { code: string; display_name: string; description?: string }
) {
  return request<APIResponse<AdminCategoryRecord>>(API_ENDPOINTS.ADMIN_CATEGORIES, {
    accessToken,
    method: "POST",
    body,
  });
}

export function toggleAdminCategory(
  accessToken: string,
  categoryId: string,
  is_active: boolean
) {
  return request<APIResponse<AdminCategoryRecord>>(
    API_ENDPOINTS.ADMIN_CATEGORY_DETAIL(categoryId),
    { accessToken, method: "PATCH", body: { is_active } }
  );
}

export function fetchAdminTaxonomy(accessToken: string, search?: string) {
  const q = search?.trim() ? `?search=${encodeURIComponent(search.trim())}` : "";
  return request<APIResponse<AdminTaxonomyRecord[]>>(`${API_ENDPOINTS.ADMIN_TAXONOMY}${q}`, {
    accessToken,
  });
}

export function createAdminTaxonomy(
  accessToken: string,
  body: { kingdom: string; family: string; genus: string; species: string }
) {
  return request<APIResponse<AdminTaxonomyRecord>>(API_ENDPOINTS.ADMIN_TAXONOMY, {
    accessToken,
    method: "POST",
    body,
  });
}

export function fetchAdminWebsiteConfig(accessToken: string) {
  return request<APIResponse<WebsiteConfiguration>>(API_ENDPOINTS.ADMIN_WEBSITE_CONFIG, {
    accessToken,
  });
}

export function updateAdminWebsiteConfig(
  accessToken: string,
  body: Partial<WebsiteConfiguration>
) {
  return request<APIResponse<WebsiteConfiguration>>(API_ENDPOINTS.ADMIN_WEBSITE_CONFIG, {
    accessToken,
    method: "PATCH",
    body,
  });
}

export function updateAdminSetting(
  accessToken: string,
  body: { key: string; value: unknown; description?: string }
) {
  return request<APIResponse<{ key: string; value: unknown }>>(API_ENDPOINTS.ADMIN_SETTINGS, {
    accessToken,
    method: "PATCH",
    body,
  });
}

export function fetchAdminAnalytics(accessToken: string) {
  return request<APIResponse<AdminAnalyticsData>>(API_ENDPOINTS.ADMIN_ANALYTICS, {
    accessToken,
  });
}

export function fetchAdminSystemHealth(accessToken: string) {
  return request<APIResponse<ServiceHealthItem[]>>(API_ENDPOINTS.ADMIN_SYSTEM_HEALTH, {
    accessToken,
  });
}

// =============================================================================
// Phase 7 — Permanent QR Generation, Printable Labels, Bulk Export & Analytics
// =============================================================================

export function fetchPlantQR(accessToken: string, plantId: string) {
  return request<APIResponse<PlantQRRecord>>(API_ENDPOINTS.QR_PLANT_GET(plantId), {
    accessToken,
  });
}

export function generatePlantQR(
  accessToken: string,
  plantId: string,
  body: { error_correction?: QRErrorCorrectionLevel; regenerate_asset?: boolean } = {}
) {
  return request<APIResponse<PlantQRRecord>>(API_ENDPOINTS.QR_PLANT_GENERATE(plantId), {
    accessToken,
    method: "POST",
    body,
  });
}

export function disablePlantQR(accessToken: string, plantId: string, reason: string) {
  return request<APIResponse<PlantQRRecord>>(API_ENDPOINTS.QR_PLANT_DISABLE(plantId), {
    accessToken,
    method: "POST",
    body: { reason },
  });
}

export function restorePlantQR(accessToken: string, plantId: string) {
  return request<APIResponse<PlantQRRecord>>(API_ENDPOINTS.QR_PLANT_RESTORE(plantId), {
    accessToken,
    method: "POST",
  });
}

export async function downloadPlantQRFile(
  accessToken: string,
  plantId: string,
  format: "png" | "svg" = "png",
  errorCorrection: QRErrorCorrectionLevel = "H"
): Promise<{ uri: string; status: number }> {
  const url = `${ENV.apiBaseUrl}${API_ENDPOINTS.QR_PLANT_DOWNLOAD(plantId)}?format=${format}&error_correction=${errorCorrection}`;
  const targetUri = `${FileSystem.cacheDirectory ?? ""}agnesflora_qr_${plantId}.${format}`;
  const res = await FileSystem.downloadAsync(url, targetUri, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (res.status < 200 || res.status >= 300) {
    throw new MobileAPIError(res.status, "QR_DOWNLOAD_FAILED", `Download failed (${res.status}).`);
  }
  return { uri: res.uri, status: res.status };
}

export async function downloadPlantLabelPDF(
  accessToken: string,
  plantId: string,
  opts: {
    template: QRLabelTemplate;
    include_photo?: boolean;
    include_location?: boolean;
    include_description?: boolean;
    include_college_branding?: boolean;
  }
): Promise<{ uri: string; status: number }> {
  const qs = [
    `template=${encodeURIComponent(opts.template)}`,
    `include_photo=${opts.include_photo ? "true" : "false"}`,
    `include_location=${opts.include_location !== false ? "true" : "false"}`,
    `include_description=${opts.include_description !== false ? "true" : "false"}`,
    `include_college_branding=${opts.include_college_branding !== false ? "true" : "false"}`,
  ].join("&");
  const url = `${ENV.apiBaseUrl}${API_ENDPOINTS.QR_PLANT_LABEL(plantId)}?${qs}`;
  const targetUri = `${FileSystem.cacheDirectory ?? ""}agnesflora_label_${plantId}_${opts.template.toLowerCase()}.pdf`;
  const res = await FileSystem.downloadAsync(url, targetUri, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (res.status < 200 || res.status >= 300) {
    throw new MobileAPIError(
      res.status,
      "PDF_DOWNLOAD_FAILED",
      `Label PDF generation failed (${res.status}).`
    );
  }
  return { uri: res.uri, status: res.status };
}

export function bulkGenerateQR(
  accessToken: string,
  body: {
    plant_ids?: string[];
    category?: string;
    all_approved?: boolean;
    error_correction?: QRErrorCorrectionLevel;
  }
) {
  return request<
    APIResponse<{
      total_selected: number;
      succeeded_count: number;
      failed_count: number;
      items: PlantQRRecord[];
      failed_items: Array<{ plant_id: string; error: string }>;
    }>
  >(API_ENDPOINTS.QR_BULK_GENERATE, {
    accessToken,
    method: "POST",
    body,
  });
}

export interface BulkExportLayoutInput {
  labels_per_page?: 2 | 4 | 6 | 8 | 10 | null;
  columns?: number | null;
  rows?: number | null;
  label_width_mm?: number | null;
  label_height_mm?: number | null;
  h_spacing_mm?: number;
  v_spacing_mm?: number;
  margin_mm?: number;
}

export async function downloadBulkQRExport(
  accessToken: string,
  body: {
    plant_ids?: string[];
    category?: string;
    location_id?: string;
    all_approved?: boolean;
    export_format: QRExportFormat;
    template: QRLabelTemplate;
    include_photo?: boolean;
    include_location?: boolean;
    include_description?: boolean;
    include_college_branding?: boolean;
    labels_per_page?: 2 | 4 | 6 | 8 | 10;
    layout?: BulkExportLayoutInput;
  }
): Promise<{ uri: string; filename: string }> {
  const url = `${ENV.apiBaseUrl}${API_ENDPOINTS.QR_BULK_EXPORT}`;
  const response = await fetch(url, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      plant_ids: body.plant_ids ?? [],
      category: body.category,
      location_id: body.location_id,
      all_approved: body.all_approved ?? false,
      export_format: body.export_format,
      template: body.template,
      include_photo: body.include_photo ?? false,
      include_location: body.include_location ?? true,
      include_description: body.include_description ?? true,
      include_college_branding: body.include_college_branding ?? true,
      layout: body.layout ?? { labels_per_page: body.labels_per_page ?? 6 },
    }),
  });
  if (!response.ok) {
    throw new MobileAPIError(
      response.status,
      "BULK_EXPORT_FAILED",
      `Bulk export failed (${response.status}).`
    );
  }
  const arrayBuf = await response.arrayBuffer();
  const bytes = new Uint8Array(arrayBuf);
  const chars: string[] = [];
  for (let i = 0; i < bytes.length; i += 1) {
    chars.push(String.fromCharCode(bytes[i] ?? 0));
  }
  const ext = body.export_format === "PDF_A4" ? "pdf" : "zip";
  const filename = `agnesflora_qr_bulk_${Date.now()}.${ext}`;
  const targetUri = `${FileSystem.cacheDirectory ?? ""}${filename}`;
  const btoaFn = (globalThis as unknown as { btoa?: (input: string) => string }).btoa;
  const b64 = btoaFn ? btoaFn(chars.join("")) : "";
  if (!b64) {
    throw new MobileAPIError(0, "EXPORT_ENCODE_FAILED", "Base64 encoder unavailable on device.");
  }
  await FileSystem.writeAsStringAsync(targetUri, b64, {
    encoding: FileSystem.EncodingType.Base64,
  });
  return { uri: targetUri, filename };
}

export function queueBulkQRExportAsync(
  accessToken: string,
  body: {
    plant_ids?: string[];
    category?: string;
    location_id?: string;
    all_approved?: boolean;
    export_format: QRExportFormat;
    template: QRLabelTemplate;
    include_photo?: boolean;
    include_location?: boolean;
    include_description?: boolean;
    include_college_branding?: boolean;
    layout?: BulkExportLayoutInput;
  }
) {
  return request<
    APIResponse<{
      id: string;
      status: string;
      plant_count: number;
      export_format: string;
      template: string;
      status_url: string;
      expires_at: string;
    }>
  >(API_ENDPOINTS.QR_BULK_EXPORT_ASYNC, {
    accessToken,
    method: "POST",
    body: {
      plant_ids: body.plant_ids ?? [],
      category: body.category,
      location_id: body.location_id,
      all_approved: body.all_approved ?? false,
      export_format: body.export_format,
      template: body.template,
      include_photo: body.include_photo ?? false,
      include_location: body.include_location ?? true,
      include_description: body.include_description ?? true,
      include_college_branding: body.include_college_branding ?? true,
      layout: body.layout ?? { labels_per_page: 6 },
    },
  });
}

export function fetchBulkExportStatus(accessToken: string, exportId: string) {
  return request<
    APIResponse<{
      id: string;
      status: "PENDING" | "PROCESSING" | "COMPLETED" | "PARTIAL" | "FAILED" | "EXPIRED";
      export_format: string;
      template: string;
      plant_count: number;
      succeeded_count: number;
      failed_items: Array<{ plant_id?: string; error: string }>;
      file_size_bytes?: number | null;
      expires_at?: string | null;
      is_expired: boolean;
      download_url?: string | null;
    }>
  >(API_ENDPOINTS.QR_BULK_STATUS(exportId), { accessToken });
}

export async function downloadQRScanHistoryCSV(
  accessToken: string
): Promise<{ uri: string; status: number }> {
  const url = `${ENV.apiBaseUrl}${API_ENDPOINTS.QR_ANALYTICS_HISTORY_CSV}`;
  const targetUri = `${FileSystem.cacheDirectory ?? ""}agnesflora_qr_scans_${Date.now()}.csv`;
  const res = await FileSystem.downloadAsync(url, targetUri, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (res.status < 200 || res.status >= 300) {
    throw new MobileAPIError(
      res.status,
      "CSV_EXPORT_FAILED",
      `CSV export failed (${res.status}).`
    );
  }
  return { uri: res.uri, status: res.status };
}

export function fetchQRAnalyticsOverview(accessToken: string, days = 30) {
  return request<APIResponse<QRAnalyticsOverview>>(
    `${API_ENDPOINTS.QR_ANALYTICS_OVERVIEW}?days=${days}`,
    { accessToken }
  );
}

export function fetchQRScanHistory(
  accessToken: string,
  params: { page?: number; page_size?: number; plant_id?: string } = {}
) {
  const parts: string[] = [];
  if (params.page) parts.push(`page=${params.page}`);
  if (params.page_size) parts.push(`page_size=${params.page_size}`);
  if (params.plant_id) parts.push(`plant_id=${encodeURIComponent(params.plant_id)}`);
  const q = parts.join("&");
  return request<PaginatedResponse<QRScanHistoryItem>>(
    `${API_ENDPOINTS.QR_ANALYTICS_HISTORY}${q ? `?${q}` : ""}`,
    { accessToken }
  );
}

// =============================================================================
// Phase 8 — Public Profile Preview & Super Admin Glossary Management
// =============================================================================

export function fetchPlantProfilePreview(accessToken: string, plantCodeOrId: string) {
  return request<APIResponse<PlantPreviewReport>>(
    API_ENDPOINTS.PUBLIC_PLANT_PREVIEW(plantCodeOrId),
    { accessToken }
  );
}

export function fetchAdminGlossary(accessToken: string) {
  return request<APIResponse<GlossaryEntry[]>>(API_ENDPOINTS.ADMIN_GLOSSARY, { accessToken });
}

export function createAdminGlossary(
  accessToken: string,
  body: { term: string; definition: string; category: string; related_terms?: string[] }
) {
  return request<APIResponse<GlossaryEntry>>(API_ENDPOINTS.ADMIN_GLOSSARY, {
    accessToken,
    method: "POST",
    body,
  });
}

export function deleteAdminGlossary(accessToken: string, entryId: string) {
  return request<APIResponse<{ id: string; deleted: boolean }>>(
    API_ENDPOINTS.ADMIN_GLOSSARY_DETAIL(entryId),
    { accessToken, method: "DELETE" }
  );
}

// =============================================================================
// Phase 9 — Botanical Intelligence, AI Identification & Data-Quality Audit
// =============================================================================

export async function studentIdentifyPlantPhoto(
  accessToken: string,
  fileUri: string,
  mimeType: string,
  organ = "auto"
): Promise<APIResponse<IdentificationResponseData>> {
  const form = new FormData();
  form.append("organ", organ);
  form.append("image", {
    uri: fileUri,
    name: "identify.jpg",
    type: mimeType || "image/jpeg",
  } as unknown as Blob);
  const resp = await fetch(`${ENV.apiBaseUrl}${API_ENDPOINTS.STUDENT_AI_IDENTIFY}`, {
    method: "POST",
    headers: { Authorization: `Bearer ${accessToken}` },
    body: form,
  });
  if (!resp.ok) {
    throw new MobileAPIError(resp.status, "AI_IDENTIFY_FAILED", `Identification failed (${resp.status}).`);
  }
  return (await resp.json()) as APIResponse<IdentificationResponseData>;
}

export function fetchAdminAIAnalytics(accessToken: string) {
  return request<APIResponse<AdminAIAnalytics>>(API_ENDPOINTS.ADMIN_AI_ANALYTICS, { accessToken });
}

export function fetchAdminDataQuality(accessToken: string) {
  return request<APIResponse<DataQualityIssue[]>>(API_ENDPOINTS.ADMIN_AI_DATA_QUALITY, {
    accessToken,
  });
}

export function resolveAdminDataQualityIssue(accessToken: string, issueId: string) {
  return request<APIResponse<{ id: string; status: string }>>(
    API_ENDPOINTS.ADMIN_AI_DATA_QUALITY_RESOLVE(issueId),
    { accessToken, method: "POST" }
  );
}

// =============================================================================
// Phase 10 — APK Releases, Security Centre & Maintenance Mode
// =============================================================================

export interface AdminReleaseItem {
  id: string;
  channel: string;
  version_name: string;
  version_code: number;
  status: string;
  validation_status: string;
  is_mandatory: boolean;
  rollout_percentage: number;
  sha256_checksum: string;
  release_notes: string;
}

export function fetchAdminReleases(accessToken: string) {
  return request<APIResponse<AdminReleaseItem[]>>(API_ENDPOINTS.ADMIN_APP_RELEASES, {
    accessToken,
  });
}

export function createAdminReleaseDraft(
  accessToken: string,
  body: {
    version_name: string;
    version_code: number;
    release_notes: string;
    min_supported_version_code: number;
    is_mandatory: boolean;
  }
) {
  return request<APIResponse<AdminReleaseItem>>(API_ENDPOINTS.ADMIN_APP_RELEASES, {
    accessToken,
    method: "POST",
    body,
  });
}

export function publishAdminRelease(accessToken: string, releaseId: string) {
  return request<APIResponse<AdminReleaseItem>>(
    API_ENDPOINTS.ADMIN_APP_RELEASE_PUBLISH(releaseId),
    { accessToken, method: "POST" }
  );
}

export function withdrawAdminRelease(accessToken: string, releaseId: string, reason: string) {
  return request<APIResponse<AdminReleaseItem>>(
    API_ENDPOINTS.ADMIN_APP_RELEASE_WITHDRAW(releaseId),
    { accessToken, method: "POST", body: { reason } }
  );
}

export function fetchAdminSecurityEvents(accessToken: string) {
  return request<
    APIResponse<
      Array<{
        id: string;
        event_type: string;
        severity: string;
        outcome: string;
        created_at: string;
      }>
    >
  >(API_ENDPOINTS.ADMIN_SECURITY_EVENTS, { accessToken });
}

export function fetchAdminSecurityAlerts(accessToken: string) {
  return request<
    APIResponse<
      Array<{
        id: string;
        severity: string;
        title: string;
        message: string;
        status: string;
        created_at: string;
      }>
    >
  >(API_ENDPOINTS.ADMIN_SECURITY_ALERTS, { accessToken });
}

export function acknowledgeAdminAlert(accessToken: string, alertId: string) {
  return request<APIResponse<{ id: string; status: string }>>(
    API_ENDPOINTS.ADMIN_SECURITY_ALERT_ACK(alertId),
    { accessToken, method: "POST" }
  );
}

export function fetchAdminMaintenance(accessToken: string) {
  return request<
    APIResponse<{
      web_enabled: boolean;
      portal_enabled?: boolean;
      mobile_enabled: boolean;
      block_access?: boolean;
      message?: string;
      scheduled_start_at?: string | null;
      scheduled_end_at?: string | null;
      window_status?: "INACTIVE" | "SCHEDULED" | "ACTIVE" | "ENDED";
      duration_minutes?: number | null;
    }>
  >(API_ENDPOINTS.ADMIN_MAINTENANCE, { accessToken });
}

export function patchAdminMaintenance(
  accessToken: string,
  body: {
    web_enabled?: boolean;
    portal_enabled?: boolean;
    mobile_enabled?: boolean;
    block_access?: boolean;
    message?: string;
    scheduled_start_at?: string | null;
    scheduled_end_at?: string | null;
    clear_schedule?: boolean;
  }
) {
  return request<APIResponse<Record<string, unknown>>>(API_ENDPOINTS.ADMIN_MAINTENANCE, {
    accessToken,
    method: "PATCH",
    body,
  });
}

export interface PublicLocationOption {
  id: string;
  zone_code: string;
  zone_name: string;
  building_or_block?: string | null;
  latitude?: number | null;
  longitude?: number | null;
}

export interface PublicFilterOptions {
  families: string[];
  habitats: string[];
}

export function fetchPublicLocations() {
  return request<APIResponse<PublicLocationOption[]>>(API_ENDPOINTS.CAMPUS_LOCATIONS);
}

export function fetchPublicFilterOptions() {
  return request<APIResponse<PublicFilterOptions>>(API_ENDPOINTS.PLANT_FILTERS);
}

export interface AdminLocationRecord {
  id: string;
  zone_code: string;
  zone_name: string;
  building_or_block?: string | null;
  description?: string | null;
  latitude?: number | null;
  longitude?: number | null;
  is_public: boolean;
}

export function fetchAdminLocations(accessToken: string) {
  return request<APIResponse<AdminLocationRecord[]>>("/api/v1/admin/locations", { accessToken });
}

export function createAdminLocation(
  accessToken: string,
  body: Omit<AdminLocationRecord, "id"> & { allow_nearby_coordinates?: boolean }
) {
  return request<APIResponse<AdminLocationRecord>>("/api/v1/admin/locations", {
    accessToken,
    method: "POST",
    body,
  });
}

export function updateAdminLocation(
  accessToken: string,
  locationId: string,
  body: Partial<Omit<AdminLocationRecord, "id" | "zone_code">> & {
    clear_coordinates?: boolean;
    allow_nearby_coordinates?: boolean;
  }
) {
  return request<APIResponse<AdminLocationRecord>>(`/api/v1/admin/locations/${locationId}`, {
    accessToken,
    method: "PATCH",
    body,
  });
}

export function deleteAdminLocation(accessToken: string, locationId: string) {
  return request<APIResponse<{ deleted: boolean; id: string }>>(
    `/api/v1/admin/locations/${locationId}`,
    { accessToken, method: "DELETE" }
  );
}

export function fetchAdminBackups(accessToken: string) {
  return request<
    APIResponse<Array<{ id: string; backup_type: string; status: string; notes?: string }>>
  >(API_ENDPOINTS.ADMIN_BACKUPS, { accessToken });
}
