import { API_ENDPOINTS } from "@agnesflora/constants";
import type {
  APIErrorResponse,
  APIResponse,
  BiodiversityStats,
  CampusZoneOverview,
  CategoryOverview,
  DynamicCollection,
  DynamicCollectionDetail,
  FamilyDetail,
  FamilySummary,
  GlossaryEntry,
  HealthReadinessData,
  HomepagePayload,
  MapPlantMarker,
  PaginatedResponse,
  PlantCategory,
  PlantFilterOptions,
  PlantSortOption,
  PlantSuggestion,
  PublicPlantDetail,
  PublicPlantSummary,
  PublicQRStatusPayload,
  QRResolutionResponse,
} from "@agnesflora/shared-types";

export const API_BASE_URL = (
  process.env.NEXT_PUBLIC_API_BASE_URL || "http://localhost:8000"
).replace(/\/$/, "");

export const SITE_URL = (
  process.env.NEXT_PUBLIC_SITE_URL || "http://localhost:3000"
).replace(/\/$/, "");

export class APIRequestError extends Error {
  status: number;
  code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

async function fetchJSON<T>(path: string, init?: RequestInit): Promise<T> {
  const url = `${API_BASE_URL}${path}`;
  const response = await fetch(url, {
    ...init,
    headers: {
      Accept: "application/json",
      ...(init?.headers || {}),
    },
  });

  if (!response.ok) {
    let code = `HTTP_${response.status}`;
    let message = `Request failed with status ${response.status}`;
    try {
      const errBody = (await response.json()) as APIErrorResponse;
      if (errBody?.error) {
        code = errBody.error.code;
        message = errBody.error.message;
      }
    } catch {
      // Keep default error info if body is not JSON.
    }
    throw new APIRequestError(response.status, code, message);
  }

  return (await response.json()) as T;
}

export async function getBackendReadiness(): Promise<{
  reachable: boolean;
  data?: HealthReadinessData;
  error?: string;
}> {
  try {
    const res = await fetchJSON<APIResponse<HealthReadinessData>>(API_ENDPOINTS.HEALTH_READY, {
      cache: "no-store",
    });
    return { reachable: true, data: res.data };
  } catch (err) {
    return {
      reachable: false,
      error: err instanceof Error ? err.message : "Backend API unreachable",
    };
  }
}

export async function fetchHomepageData(): Promise<{
  data: HomepagePayload | null;
  errorCode?: string;
  errorMessage?: string;
}> {
  try {
    const res = await fetchJSON<APIResponse<HomepagePayload>>(API_ENDPOINTS.PLANT_HOMEPAGE, {
      next: { revalidate: 120 },
    });
    return { data: res.data };
  } catch (err) {
    if (err instanceof APIRequestError) {
      return { data: null, errorCode: err.code, errorMessage: err.message };
    }
    return {
      data: null,
      errorCode: "API_UNREACHABLE",
      errorMessage: "Unable to connect to the AgnesFlora backend API.",
    };
  }
}

export async function fetchPublicStats(): Promise<BiodiversityStats | null> {
  try {
    const res = await fetchJSON<APIResponse<BiodiversityStats>>(API_ENDPOINTS.PLANT_STATS, {
      next: { revalidate: 120 },
    });
    return res.data;
  } catch {
    return null;
  }
}

export async function fetchCategoriesOverview(): Promise<{
  data: CategoryOverview[] | null;
  errorCode?: string;
  errorMessage?: string;
}> {
  try {
    const res = await fetchJSON<APIResponse<CategoryOverview[]>>(
      API_ENDPOINTS.PLANT_CATEGORIES_OVERVIEW,
      { next: { revalidate: 300 } }
    );
    return { data: res.data };
  } catch (err) {
    return {
      data: null,
      errorCode: err instanceof APIRequestError ? err.code : "API_UNREACHABLE",
      errorMessage: err instanceof Error ? err.message : "Unable to load botanical categories.",
    };
  }
}

export async function fetchFilterOptions(): Promise<PlantFilterOptions | null> {
  try {
    const res = await fetchJSON<APIResponse<PlantFilterOptions>>(API_ENDPOINTS.PLANT_FILTERS, {
      next: { revalidate: 300 },
    });
    return res.data;
  } catch {
    return null;
  }
}

export async function fetchSearchSuggestions(
  q: string,
  limit = 8
): Promise<PlantSuggestion[]> {
  if (!q.trim()) return [];
  const res = await fetchJSON<APIResponse<PlantSuggestion[]>>(
    `${API_ENDPOINTS.PLANT_SUGGESTIONS}?q=${encodeURIComponent(q.trim())}&limit=${limit}`,
    { cache: "no-store" }
  );
  return res.data;
}

export async function fetchCampusLocations(): Promise<{
  data: CampusZoneOverview[] | null;
  errorCode?: string;
  errorMessage?: string;
}> {
  try {
    const res = await fetchJSON<APIResponse<CampusZoneOverview[]>>(
      API_ENDPOINTS.CAMPUS_LOCATIONS,
      { next: { revalidate: 300 } }
    );
    return { data: res.data };
  } catch (err) {
    return {
      data: null,
      errorCode: err instanceof APIRequestError ? err.code : "API_UNREACHABLE",
      errorMessage: err instanceof Error ? err.message : "Unable to load campus locations.",
    };
  }
}

export interface PlantQueryParams {
  search?: string;
  category?: PlantCategory;
  family?: string;
  is_native?: boolean;
  is_flowering?: boolean;
  habitat?: string;
  use?: string;
  location_code?: string;
  sort?: PlantSortOption;
  page?: number;
  page_size?: number;
}

export async function fetchPublicPlants(
  params: PlantQueryParams
): Promise<PaginatedResponse<PublicPlantSummary>> {
  const qs = new URLSearchParams();
  if (params.search?.trim()) qs.set("search", params.search.trim());
  if (params.category) qs.set("category", params.category);
  if (params.family?.trim()) qs.set("family", params.family.trim());
  if (typeof params.is_native === "boolean") qs.set("is_native", String(params.is_native));
  if (typeof params.is_flowering === "boolean") qs.set("is_flowering", String(params.is_flowering));
  if (params.habitat?.trim()) qs.set("habitat", params.habitat.trim());
  if (params.use?.trim()) qs.set("use", params.use.trim());
  if (params.location_code?.trim()) qs.set("location_code", params.location_code.trim());
  if (params.sort) qs.set("sort", params.sort);
  if (params.page) qs.set("page", String(params.page));
  if (params.page_size) qs.set("page_size", String(params.page_size));
  const query = qs.toString();
  return fetchJSON<PaginatedResponse<PublicPlantSummary>>(
    `${API_ENDPOINTS.PLANTS}${query ? `?${query}` : ""}`,
    { next: { revalidate: 60 } }
  );
}

export async function fetchPublicPlantBySlug(slug: string): Promise<APIResponse<PublicPlantDetail>> {
  return fetchJSON<APIResponse<PublicPlantDetail>>(
    `${API_ENDPOINTS.PLANTS}/${encodeURIComponent(slug)}`,
    { next: { revalidate: 120 } }
  );
}

export async function resolvePublicQRCode(code: string): Promise<APIResponse<QRResolutionResponse>> {
  return fetchJSON<APIResponse<QRResolutionResponse>>(
    `${API_ENDPOINTS.QR_RESOLVE(code)}?source=WEB`,
    { cache: "no-store" }
  );
}

export async function resolvePublicQRStatus(
  code: string
): Promise<APIResponse<PublicQRStatusPayload>> {
  return fetchJSON<APIResponse<PublicQRStatusPayload>>(
    API_ENDPOINTS.QR_PUBLIC_RESOLVE(code),
    { cache: "no-store" }
  );
}

export async function fetchPublicFamilies(): Promise<FamilySummary[]> {
  try {
    const res = await fetchJSON<APIResponse<FamilySummary[]>>(API_ENDPOINTS.PUBLIC_FAMILIES, {
      next: { revalidate: 300 },
    });
    return res.data;
  } catch {
    return [];
  }
}

export async function fetchPublicFamilyDetail(slug: string): Promise<FamilyDetail | null> {
  try {
    const res = await fetchJSON<APIResponse<FamilyDetail>>(
      API_ENDPOINTS.PUBLIC_FAMILY_DETAIL(slug),
      { next: { revalidate: 300 } }
    );
    return res.data;
  } catch {
    return null;
  }
}

export async function fetchPublicCollections(): Promise<DynamicCollection[]> {
  try {
    const res = await fetchJSON<APIResponse<DynamicCollection[]>>(
      API_ENDPOINTS.PUBLIC_COLLECTIONS,
      { next: { revalidate: 300 } }
    );
    return res.data;
  } catch {
    return [];
  }
}

export async function fetchPublicCollectionDetail(
  slug: string
): Promise<DynamicCollectionDetail | null> {
  try {
    const res = await fetchJSON<APIResponse<DynamicCollectionDetail>>(
      API_ENDPOINTS.PUBLIC_COLLECTION_DETAIL(slug),
      { next: { revalidate: 180 } }
    );
    return res.data;
  } catch {
    return null;
  }
}

export async function fetchPublicGlossary(q?: string): Promise<GlossaryEntry[]> {
  try {
    const qs = q?.trim() ? `?q=${encodeURIComponent(q.trim())}` : "";
    const res = await fetchJSON<APIResponse<GlossaryEntry[]>>(
      `${API_ENDPOINTS.PUBLIC_GLOSSARY}${qs}`,
      { next: { revalidate: 300 } }
    );
    return res.data;
  } catch {
    return [];
  }
}

export async function fetchPublicGlossaryTerm(slug: string): Promise<GlossaryEntry | null> {
  try {
    const res = await fetchJSON<APIResponse<GlossaryEntry>>(
      API_ENDPOINTS.PUBLIC_GLOSSARY_TERM(slug),
      { next: { revalidate: 300 } }
    );
    return res.data;
  } catch {
    return null;
  }
}

export async function fetchPublicMapPlants(): Promise<MapPlantMarker[]> {
  try {
    const res = await fetchJSON<APIResponse<MapPlantMarker[]>>(API_ENDPOINTS.PUBLIC_MAP_PLANTS, {
      next: { revalidate: 180 },
    });
    return res.data;
  } catch {
    return [];
  }
}
