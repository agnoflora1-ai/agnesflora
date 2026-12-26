from __future__ import annotations

from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field

PlantCategory = Literal[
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
]

ConservationStatus = Literal[
    "UNKNOWN",
    "LEAST_CONCERN",
    "NEAR_THREATENED",
    "VULNERABLE",
    "ENDANGERED",
    "CRITICALLY_ENDANGERED",
    "CULTIVATED",
]

AppRole = Literal["STUDENT", "TEACHER", "SUPER_ADMIN"]
ReleaseChannel = Literal["internal", "staging", "production"]
ReleaseStatus = Literal["DRAFT", "TESTING", "PUBLISHED", "DEPRECATED", "REVOKED"]


ThemePreference = Literal["system", "light", "dark"]


class NotificationPreferences(BaseModel):
    push_enabled: bool = True
    submission_updates: bool = True
    app_updates: bool = True
    announcements: bool = True


class ProfileResponse(BaseModel):
    user_id: str
    email: str
    full_name: str
    role: AppRole
    department_code: str | None = None
    register_number: str | None = None
    phone: str | None = None
    avatar_storage_path: str | None = None
    avatar_url: str | None = None
    academic_year: str | None = None
    designation: str | None = None
    theme_preference: ThemePreference = "system"
    notification_preferences: NotificationPreferences = Field(
        default_factory=NotificationPreferences
    )
    is_active: bool = True


class ProfileUpdateRequest(BaseModel):
    """Explicitly excludes role, department, email, register_number, designation, and is_active."""

    full_name: str | None = Field(default=None, min_length=1, max_length=160)
    phone: str | None = Field(default=None, min_length=7, max_length=24)
    academic_year: str | None = Field(default=None, min_length=2, max_length=40)
    theme_preference: ThemePreference | None = None
    notification_preferences: NotificationPreferences | None = None


class PlantImagePublic(BaseModel):
    id: str
    storage_bucket: str
    storage_path: str
    public_url: str | None = None
    alt_text: str = ""
    caption: str | None = None
    is_primary: bool = False
    sort_order: int = 0


class PlantLocationPublic(BaseModel):
    id: str
    zone_code: str
    zone_name: str
    building_or_block: str | None = None
    latitude: float | None = None
    longitude: float | None = None


class PlantTaxonomyPublic(BaseModel):
    id: str
    kingdom: str | None = None
    phylum: str | None = None
    class_name: str | None = None
    order_name: str | None = None
    family: str
    genus: str
    species: str
    scientific_name: str
    author_citation: str | None = None


PlantSortOption = Literal[
    "name_asc",
    "name_desc",
    "scientific_asc",
    "newest",
    "featured",
]


class PublicPlantSummary(BaseModel):
    id: str
    accession_code: str
    slug: str
    common_name: str
    local_name: str | None = None
    scientific_name: str
    category: PlantCategory
    conservation_status: ConservationStatus = "UNKNOWN"
    summary: str | None = None
    primary_image_url: str | None = None
    location_name: str | None = None
    location_code: str | None = None
    family: str | None = None
    is_native: bool | None = None
    is_flowering: bool | None = None
    habitat: str | None = None
    uses_tags: list[str] = Field(default_factory=list)
    is_featured: bool = False


class PublicPlantDetail(PublicPlantSummary):
    description: str | None = None
    morphological_notes: str | None = None
    ecological_notes: str | None = None
    medicinal_uses: str | None = None
    native_region: str | None = None
    distribution: str | None = None
    blooming_season: str | None = None
    planted_year: int | None = None
    latitude: float | None = None
    longitude: float | None = None
    taxonomy: PlantTaxonomyPublic | None = None
    location: PlantLocationPublic | None = None
    images: list[PlantImagePublic] = Field(default_factory=list)
    qr_code: str | None = None
    related_plants: list[PublicPlantSummary] = Field(default_factory=list)
    updated_at: datetime | None = None


class BiodiversityStats(BaseModel):
    total_plants: int = 0
    total_families: int = 0
    total_genera: int = 0
    active_categories: int = 0
    native_species: int = 0
    flowering_species: int = 0
    campus_zones: int = 0


class CategoryOverview(BaseModel):
    category: PlantCategory
    slug: str
    label: str
    plant_count: int = 0
    sample_image_url: str | None = None


class PlantSuggestion(BaseModel):
    slug: str
    common_name: str
    scientific_name: str
    local_name: str | None = None
    family: str | None = None
    category: PlantCategory
    match_type: Literal["common_name", "scientific_name", "local_name", "family", "fuzzy"]


class CampusZoneOverview(BaseModel):
    id: str
    zone_code: str
    zone_name: str
    building_or_block: str | None = None
    description: str | None = None
    latitude: float | None = None
    longitude: float | None = None
    altitude_m: float | None = None
    plant_count: int = 0


class PlantFilterLocationOption(BaseModel):
    zone_code: str
    zone_name: str


class PlantFilterOptions(BaseModel):
    categories: list[PlantCategory] = Field(default_factory=list)
    families: list[str] = Field(default_factory=list)
    habitats: list[str] = Field(default_factory=list)
    uses: list[str] = Field(default_factory=list)
    locations: list[PlantFilterLocationOption] = Field(default_factory=list)


class HomepagePayload(BaseModel):
    stats: BiodiversityStats
    categories: list[CategoryOverview]
    featured_plants: list[PublicPlantSummary]
    plant_of_the_day: PublicPlantSummary | None = None
    campus_zones: list[CampusZoneOverview]
    has_published_plants: bool = False


class QRResolutionResponse(BaseModel):
    code: str
    target_path: str
    label_title: str | None = None
    plant: PublicPlantDetail


class NotificationItem(BaseModel):
    id: str
    type: str
    title: str
    body: str
    data: dict = Field(default_factory=dict)
    is_read: bool
    read_at: datetime | None = None
    created_at: datetime


class AppReleaseSummary(BaseModel):
    id: str
    channel: ReleaseChannel
    version_name: str
    version_code: int
    release_notes: str
    min_supported_version_code: int
    is_mandatory: bool
    file_size_bytes: int | None = None
    sha256_checksum: str
    status: ReleaseStatus
    published_at: datetime | None = None


class AppUpdateCheckResponse(BaseModel):
    channel: ReleaseChannel
    current_version_code: int
    update_available: bool
    is_mandatory: bool
    latest_release: AppReleaseSummary | None = None
    download_url: str | None = None
    download_url_expires_in_seconds: int | None = None
