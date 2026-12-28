import { API_ENDPOINTS } from "@agnesflora/constants";
import type {
  APIErrorResponse,
  APIResponse,
  AppRole,
  ConservationStatus,
  PaginatedResponse,
  PlantSubmissionPayload,
  UserProfile,
} from "@agnesflora/shared-types";

export const API_BASE_URL = (
  process.env.NEXT_PUBLIC_API_BASE_URL || "http://localhost:8000"
).replace(/\/$/, "");

export const PUBLIC_SITE_URL = (
  process.env.NEXT_PUBLIC_PUBLIC_SITE_URL || "http://localhost:3000"
).replace(/\/$/, "");

export class PortalAPIError extends Error {
  status: number;
  code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export async function apiRequest<T>(
  path: string,
  options: { token?: string | null; method?: string; body?: unknown } = {}
): Promise<T> {
  const headers: Record<string, string> = { Accept: "application/json" };
  if (options.token) headers.Authorization = `Bearer ${options.token}`;
  if (options.body !== undefined) headers["Content-Type"] = "application/json";

  const resp = await fetch(`${API_BASE_URL}${path}`, {
    method: options.method ?? "GET",
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
    cache: "no-store",
  });

  if (!resp.ok) {
    let code = `HTTP_${resp.status}`;
    let msg = `Request failed (${resp.status})`;
    try {
      const errJson = (await resp.json()) as APIErrorResponse;
      if (errJson?.error) {
        code = errJson.error.code;
        msg = errJson.error.message;
      }
    } catch {
      // keep default
    }
    throw new PortalAPIError(resp.status, code, msg);
  }
  return (await resp.json()) as T;
}

export async function downloadBlob(
  path: string,
  token: string,
  init: { method?: string; body?: unknown } = {}
): Promise<Blob> {
  const headers: Record<string, string> = { Authorization: `Bearer ${token}` };
  if (init.body !== undefined) headers["Content-Type"] = "application/json";
  const resp = await fetch(`${API_BASE_URL}${path}`, {
    method: init.method ?? "GET",
    headers,
    body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
  });
  if (!resp.ok) {
    throw new PortalAPIError(resp.status, "DOWNLOAD_FAILED", `Download failed (${resp.status})`);
  }
  return resp.blob();
}

export function triggerBrowserDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

// Auth
export const fetchMe = (token: string) =>
  apiRequest<APIResponse<UserProfile>>(API_ENDPOINTS.AUTH_ME, { token });

// Notifications
export const fetchNotifications = (token: string) =>
  apiRequest<APIResponse<Array<{ id: string; title: string; body: string; is_read: boolean; created_at: string }>>>(
    API_ENDPOINTS.NOTIFICATIONS,
    { token }
  );
export const markAllRead = (token: string) =>
  apiRequest<APIResponse<{ marked_read: number }>>(API_ENDPOINTS.NOTIFICATIONS_READ_ALL, {
    token,
    method: "POST",
  });

// Student
export const fetchStudentDashboard = (token: string) =>
  apiRequest<APIResponse<Record<string, unknown>>>(API_ENDPOINTS.STUDENT_DASHBOARD, { token });

export const fetchStudentPlants = (token: string, params: { status?: string; search?: string } = {}) => {
  const qs = new URLSearchParams();
  if (params.status && params.status !== "ALL") qs.set("status", params.status);
  if (params.search?.trim()) qs.set("search", params.search.trim());
  const q = qs.toString();
  return apiRequest<PaginatedResponse<Record<string, unknown>>>(
    `${API_ENDPOINTS.STUDENT_PLANTS}${q ? `?${q}` : ""}`,
    { token }
  );
};

export const createStudentDraft = (token: string, payload: PlantSubmissionPayload) =>
  apiRequest<APIResponse<{ id: string; submission_code: string }>>(API_ENDPOINTS.STUDENT_PLANTS, {
    token,
    method: "POST",
    body: { payload },
  });

export const submitStudentPlant = (token: string, id: string) =>
  apiRequest<APIResponse<Record<string, unknown>>>(API_ENDPOINTS.STUDENT_PLANT_SUBMIT(id), {
    token,
    method: "POST",
  });

export const deleteStudentDraft = (token: string, id: string) =>
  apiRequest<APIResponse<Record<string, unknown>>>(API_ENDPOINTS.STUDENT_PLANT_DETAIL(id), {
    token,
    method: "DELETE",
  });

export async function uploadStudentImage(
  token: string,
  submissionId: string,
  file: File,
  imageType = "WHOLE_PLANT"
) {
  const form = new FormData();
  form.append("image_type", imageType);
  form.append("file", file);
  const resp = await fetch(`${API_BASE_URL}${API_ENDPOINTS.STUDENT_PLANT_IMAGES(submissionId)}`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}` },
    body: form,
  });
  if (!resp.ok) {
    let code = "UPLOAD_FAILED";
    let msg = `Image upload failed (${resp.status})`;
    try {
      const errJson = (await resp.json()) as APIErrorResponse;
      if (errJson?.error) {
        code = errJson.error.code || code;
        msg = errJson.error.message || msg;
      }
    } catch {
      // keep default
    }
    throw new PortalAPIError(resp.status, code, msg);
  }
  return resp.json();
}

// Teacher
export const fetchTeacherDashboard = (token: string) =>
  apiRequest<APIResponse<Record<string, unknown>>>(API_ENDPOINTS.TEACHER_DASHBOARD, { token });

export const fetchTeacherSubmissions = (token: string, statusFilter = "ALL") => {
  const qs = statusFilter !== "ALL" ? `?status=${encodeURIComponent(statusFilter)}` : "";
  return apiRequest<PaginatedResponse<Record<string, unknown>>>(
    `${API_ENDPOINTS.TEACHER_SUBMISSIONS}${qs}`,
    { token }
  );
};

export const fetchTeacherSubmissionDetail = (token: string, id: string) =>
  apiRequest<APIResponse<Record<string, unknown>>>(API_ENDPOINTS.TEACHER_SUBMISSION_DETAIL(id), {
    token,
  });

export const teacherApproveSubmission = (
  token: string,
  id: string,
  body: { verification_notes?: string; expected_lock_version?: number }
) =>
  apiRequest<APIResponse<Record<string, unknown>>>(API_ENDPOINTS.TEACHER_SUBMISSION_APPROVE(id), {
    token,
    method: "POST",
    body,
  });

export const teacherRejectSubmission = (
  token: string,
  id: string,
  body: { rejection_category: string; written_explanation: string; expected_lock_version?: number }
) =>
  apiRequest<APIResponse<Record<string, unknown>>>(API_ENDPOINTS.TEACHER_SUBMISSION_REJECT(id), {
    token,
    method: "POST",
    body,
  });

export const teacherRequestCorrections = (
  token: string,
  id: string,
  body: { fields_requiring_correction: string[]; overall_explanation: string; expected_lock_version?: number }
) =>
  apiRequest<APIResponse<Record<string, unknown>>>(
    API_ENDPOINTS.TEACHER_SUBMISSION_CORRECTIONS(id),
    { token, method: "POST", body }
  );

export const fetchTeacherPlants = (token: string) =>
  apiRequest<APIResponse<Array<Record<string, unknown>>>>(API_ENDPOINTS.TEACHER_PLANTS, { token });

export const updatePlantConservationStatus = (
  token: string,
  plantId: string,
  conservation_status: ConservationStatus
) =>
  apiRequest<APIResponse<Record<string, unknown>>>(API_ENDPOINTS.TEACHER_PLANT_DETAIL(plantId), {
    token,
    method: "PATCH",
    body: {
      conservation_status,
      edit_reason: `Updated conservation status to ${conservation_status}`,
    },
  });

export const syncApprovedImages = (token: string) =>
  apiRequest<
    APIResponse<{
      submissions_checked: number;
      promoted: number;
      skipped_already_public: number;
      failed: Array<{ submission_id: string; src_path?: string; error: string }>;
    }>
  >("/api/v1/teacher/plants/sync-approved-images", { token, method: "POST" });

// Super Admin
export const fetchAdminDashboard = (token: string) =>
  apiRequest<APIResponse<Record<string, unknown>>>(API_ENDPOINTS.ADMIN_DASHBOARD, { token });

export const fetchAdminUsers = (token: string, search = "") => {
  const qs = search.trim() ? `?search=${encodeURIComponent(search.trim())}` : "";
  return apiRequest<PaginatedResponse<Record<string, unknown>>>(
    `${API_ENDPOINTS.ADMIN_USERS}${qs}`,
    { token }
  );
};

export const inviteAdminUser = (
  token: string,
  body: {
    email: string;
    full_name: string;
    role: "STUDENT" | "TEACHER";
    department_code?: string;
    initial_password?: string;
  }
) =>
  apiRequest<APIResponse<Record<string, unknown>>>(API_ENDPOINTS.ADMIN_USERS, {
    token,
    method: "POST",
    body,
  });

export const setAdminUserStatus = (
  token: string,
  userId: string,
  action: "activate" | "suspend" | "deactivate",
  reason?: string
) => {
  const ep =
    action === "activate"
      ? API_ENDPOINTS.ADMIN_USER_ACTIVATE(userId)
      : action === "suspend"
        ? API_ENDPOINTS.ADMIN_USER_SUSPEND(userId)
        : API_ENDPOINTS.ADMIN_USER_DEACTIVATE(userId);
  return apiRequest<APIResponse<Record<string, unknown>>>(ep, {
    token,
    method: "POST",
    body: { reason: reason || null },
  });
};

export const changeAdminUserRole = (
  token: string,
  userId: string,
  new_role: AppRole,
  confirm_promotion = false
) =>
  apiRequest<APIResponse<Record<string, unknown>>>(API_ENDPOINTS.ADMIN_USER_CHANGE_ROLE(userId), {
    token,
    method: "POST",
    body: { new_role, confirm_promotion },
  });

export const fetchAdminPlants = (token: string) =>
  apiRequest<APIResponse<Array<Record<string, unknown>>>>(API_ENDPOINTS.ADMIN_PLANTS, { token });

export const adminArchiveToggle = (
  token: string,
  plantId: string,
  action: "archive" | "restore"
) =>
  apiRequest<APIResponse<Record<string, unknown>>>(
    action === "archive"
      ? API_ENDPOINTS.ADMIN_PLANT_ARCHIVE(plantId)
      : API_ENDPOINTS.ADMIN_PLANT_RESTORE(plantId),
    { token, method: "POST" }
  );

export const fetchAdminSystemHealth = (token: string) =>
  apiRequest<APIResponse<Array<{ service: string; status: string; latency_ms?: number | null; detail?: string | null }>>>(
    API_ENDPOINTS.ADMIN_SYSTEM_HEALTH,
    { token }
  );

export const fetchAdminSecurityEvents = (token: string) =>
  apiRequest<APIResponse<Array<{ id: string; event_type: string; severity: string; outcome: string; created_at: string }>>>(
    API_ENDPOINTS.ADMIN_SECURITY_EVENTS,
    { token }
  );

export const fetchSecurityOverview = (token: string) =>
  apiRequest<APIResponse<Record<string, unknown>>>(API_ENDPOINTS.ADMIN_SECURITY_OVERVIEW, { token });

export const fetchSecurityMetrics = (token: string, window = "1h") =>
  apiRequest<APIResponse<Record<string, unknown>>>(
    `${API_ENDPOINTS.ADMIN_SECURITY_METRICS}?window=${encodeURIComponent(window)}`,
    { token }
  );

export const fetchSecurityIncidents = (token: string, statusFilter = "", severity = "") => {
  const params = new URLSearchParams();
  if (statusFilter) params.set("status", statusFilter);
  if (severity) params.set("severity", severity);
  const query = params.toString();
  return apiRequest<APIResponse<Array<Record<string, unknown>>>>(
    `${API_ENDPOINTS.ADMIN_SECURITY_INCIDENTS}${query ? `?${query}` : ""}`,
    { token }
  );
};

export const acknowledgeSecurityIncident = (token: string, id: string, notes = "") =>
  apiRequest<APIResponse<Record<string, unknown>>>(API_ENDPOINTS.ADMIN_SECURITY_INCIDENT_ACK(id), {
    token,
    method: "POST",
    body: { notes: notes || null },
  });

export const resolveSecurityIncident = (token: string, id: string, notes = "") =>
  apiRequest<APIResponse<Record<string, unknown>>>(API_ENDPOINTS.ADMIN_SECURITY_INCIDENT_RESOLVE(id), {
    token,
    method: "POST",
    body: { notes: notes || null },
  });

export const reopenSecurityIncident = (token: string, id: string, notes = "") =>
  apiRequest<APIResponse<Record<string, unknown>>>(API_ENDPOINTS.ADMIN_SECURITY_INCIDENT_REOPEN(id), {
    token,
    method: "POST",
    body: { notes: notes || null },
  });

export const fetchBlockedIPs = (token: string) =>
  apiRequest<APIResponse<Array<Record<string, unknown>>>>(
    API_ENDPOINTS.ADMIN_SECURITY_BLOCKED_IPS,
    { token }
  );

export const blockIP = (
  token: string,
  body: { ip_address: string; reason: string; duration_minutes: number }
) =>
  apiRequest<APIResponse<Record<string, unknown>>>(API_ENDPOINTS.ADMIN_SECURITY_BLOCKED_IPS, {
    token,
    method: "POST",
    body,
  });

export const unblockIP = (token: string, id: string) =>
  apiRequest<APIResponse<Record<string, unknown>>>(
    API_ENDPOINTS.ADMIN_SECURITY_BLOCKED_IP_DETAIL(id),
    { token, method: "DELETE" }
  );

export const fetchLoadTests = (token: string) =>
  apiRequest<APIResponse<Array<Record<string, unknown>>>>(
    API_ENDPOINTS.ADMIN_SECURITY_LOAD_TESTS,
    { token }
  );

export const fetchLoadTestEnvironments = (token: string) =>
  apiRequest<APIResponse<Array<{ id: "staging-api" | "staging-web"; display_name: string; enabled: boolean }>>>(
    API_ENDPOINTS.ADMIN_SECURITY_LOAD_TEST_ENVIRONMENTS,
    { token }
  );

export const fetchLoadTestWorkerStatus = (token: string) =>
  apiRequest<APIResponse<Record<string, unknown>>>(
    API_ENDPOINTS.ADMIN_SECURITY_LOAD_TEST_WORKER_STATUS,
    { token }
  );

export const fetchLoadTestResults = (token: string, id: string) =>
  apiRequest<APIResponse<{
    job: Record<string, unknown>;
    result: Record<string, unknown> | null;
  }>>(
    API_ENDPOINTS.ADMIN_SECURITY_LOAD_TEST_RESULTS(id),
    { token }
  );

export const fetchLoadTestLogs = (token: string, id: string) =>
  apiRequest<APIResponse<Array<Record<string, unknown>>>>(
    API_ENDPOINTS.ADMIN_SECURITY_LOAD_TEST_LOGS(id),
    { token }
  );

export const createLoadTest = (
  token: string,
  body: {
    environment_id: "staging-api" | "staging-web";
    profile: string;
    scenario: string;
    virtual_users: number;
    request_rate: number;
    duration_seconds: number;
    ramp_up_seconds: number;
    max_request_count: number;
    idempotency_key: string;
  }
) =>
  apiRequest<APIResponse<Record<string, unknown>>>(API_ENDPOINTS.ADMIN_SECURITY_LOAD_TESTS, {
    token,
    method: "POST",
    body,
  });

export const cancelLoadTest = (token: string, id: string) =>
  apiRequest<APIResponse<Record<string, unknown>>>(
    API_ENDPOINTS.ADMIN_SECURITY_LOAD_TEST_CANCEL(id),
    { token, method: "POST" }
  );

export const fetchAdminReleases = (token: string) =>
  apiRequest<APIResponse<Array<Record<string, unknown>>>>(API_ENDPOINTS.ADMIN_APP_RELEASES, { token });

export const fetchAdminMaintenance = (token: string) =>
  apiRequest<
    APIResponse<{
      web_enabled: boolean;
      portal_enabled?: boolean;
      mobile_enabled: boolean;
      block_access?: boolean;
      message?: string;
      scheduled_start_at?: string | null;
      scheduled_end_at?: string | null;
      expected_completion_at?: string | null;
      window_status?: string;
      duration_minutes?: number | null;
    }>
  >(API_ENDPOINTS.ADMIN_MAINTENANCE, { token });

export const updateAdminMaintenance = (
  token: string,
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
) =>
  apiRequest<APIResponse<Record<string, unknown>>>(API_ENDPOINTS.ADMIN_MAINTENANCE, {
    token,
    method: "PATCH",
    body,
  });

export const fetchAdminGlossary = (token: string) =>
  apiRequest<APIResponse<Array<{ id: string; term: string; category: string; definition: string }>>>(
    API_ENDPOINTS.ADMIN_GLOSSARY,
    { token }
  );

export const createAdminGlossary = (
  token: string,
  body: { term: string; category: string; definition: string }
) =>
  apiRequest<APIResponse<Record<string, unknown>>>(API_ENDPOINTS.ADMIN_GLOSSARY, {
    token,
    method: "POST",
    body,
  });

export const deleteAdminGlossary = (token: string, id: string) =>
  apiRequest<APIResponse<Record<string, unknown>>>(API_ENDPOINTS.ADMIN_GLOSSARY_DETAIL(id), {
    token,
    method: "DELETE",
  });

export const fetchAdminAIAnalytics = (token: string) =>
  apiRequest<APIResponse<Record<string, unknown>>>(API_ENDPOINTS.ADMIN_AI_ANALYTICS, { token });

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

export const fetchAdminLocations = (token: string) =>
  apiRequest<APIResponse<AdminLocationRecord[]>>("/api/v1/admin/locations", { token });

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

export const fetchPublicLocations = () =>
  apiRequest<APIResponse<PublicLocationOption[]>>(API_ENDPOINTS.CAMPUS_LOCATIONS);

export const fetchPublicFilterOptions = () =>
  apiRequest<APIResponse<PublicFilterOptions>>(API_ENDPOINTS.PLANT_FILTERS);

export const createAdminLocation = (
  token: string,
  body: Omit<AdminLocationRecord, "id"> & { allow_nearby_coordinates?: boolean }
) =>
  apiRequest<APIResponse<AdminLocationRecord>>("/api/v1/admin/locations", {
    token,
    method: "POST",
    body,
  });

export const updateAdminLocation = (
  token: string,
  locationId: string,
  body: Partial<Omit<AdminLocationRecord, "id" | "zone_code">> & {
    clear_coordinates?: boolean;
    allow_nearby_coordinates?: boolean;
  }
) =>
  apiRequest<APIResponse<AdminLocationRecord>>(`/api/v1/admin/locations/${locationId}`, {
    token,
    method: "PATCH",
    body,
  });

export const deleteAdminLocation = (token: string, locationId: string) =>
  apiRequest<APIResponse<{ deleted: boolean; id: string }>>(
    `/api/v1/admin/locations/${locationId}`,
    { token, method: "DELETE" }
  );

export const fetchQRAnalyticsOverview = (token: string, days = 30) =>
  apiRequest<APIResponse<Record<string, unknown>>>(
    `${API_ENDPOINTS.QR_ANALYTICS_OVERVIEW}?days=${days}`,
    { token }
  );
