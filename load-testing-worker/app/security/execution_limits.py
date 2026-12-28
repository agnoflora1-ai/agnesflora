from __future__ import annotations

from dataclasses import dataclass


MAX_VIRTUAL_USERS = 10
MAX_DURATION_SECONDS = 60
MAX_REQUEST_COUNT = 1000
MAX_REQUESTS_PER_SECOND = 5
MAX_RAMP_UP_SECONDS = 30
ALLOWED_PROFILES = {"SMOKE", "NORMAL", "GRADUAL", "RECOVERY"}
ALLOWED_SCENARIOS = {"HEALTH", "PUBLIC_READ_ONLY", "PUBLIC_VISITOR"}


@dataclass(frozen=True)
class LoadTestJob:
    id: str
    environment_id: str
    profile: str
    scenario: str
    virtual_users: int
    duration_seconds: int
    ramp_up_seconds: int
    request_rate: int
    max_request_count: int

    @classmethod
    def from_payload(cls, payload: dict[str, object]) -> LoadTestJob:
        job = cls(
            id=str(payload["id"]),
            environment_id=str(payload["environment_id"]),
            profile=str(payload["profile"]),
            scenario=str(payload["scenario"]),
            virtual_users=int(payload["virtual_users"]),
            duration_seconds=int(payload["duration_seconds"]),
            ramp_up_seconds=int(payload["ramp_up_seconds"]),
            request_rate=int(payload["request_rate"]),
            max_request_count=int(payload["max_request_count"]),
        )
        job.validate()
        return job

    def validate(self) -> None:
        if self.environment_id not in {"staging-api", "staging-web"}:
            raise ValueError("Only configured staging environments are permitted.")
        if self.profile not in ALLOWED_PROFILES or self.scenario not in ALLOWED_SCENARIOS:
            raise ValueError("Unsupported profile or scenario.")
        profile_limits = {
            "SMOKE": (2, 15, 1, 15),
            "NORMAL": (5, 30, 2, 60),
            "GRADUAL": (10, 60, 5, 1000),
            "RECOVERY": (2, 30, 1, 30),
        }
        max_users, max_duration, max_rate, max_requests = profile_limits[self.profile]
        if (
            self.virtual_users > max_users
            or self.duration_seconds > max_duration
            or self.request_rate > max_rate
            or self.max_request_count > max_requests
        ):
            raise ValueError("Test parameters exceed the selected profile's safety budget.")
        if self.environment_id == "staging-web" and self.scenario != "PUBLIC_VISITOR":
            raise ValueError("Staging website tests may use only the public visitor scenario.")
        if self.environment_id == "staging-api" and self.scenario == "PUBLIC_VISITOR":
            raise ValueError("The public visitor scenario is only valid for the staging website.")
        if self.profile == "RECOVERY":
            allowed_scenario = "HEALTH" if self.environment_id == "staging-api" else "PUBLIC_VISITOR"
            if self.scenario != allowed_scenario or self.max_request_count < 2:
                raise ValueError("Recovery requires a health-only test and a separate recovery request.")
        if not 1 <= self.virtual_users <= MAX_VIRTUAL_USERS:
            raise ValueError("Virtual user limit exceeded.")
        if not 10 <= self.duration_seconds <= MAX_DURATION_SECONDS:
            raise ValueError("Duration limit exceeded.")
        if not 0 <= self.ramp_up_seconds <= min(MAX_RAMP_UP_SECONDS, self.duration_seconds):
            raise ValueError("Ramp-up limit exceeded.")
        if not 1 <= self.request_rate <= MAX_REQUESTS_PER_SECOND:
            raise ValueError("Request rate limit exceeded.")
        if not 1 <= self.max_request_count <= MAX_REQUEST_COUNT:
            raise ValueError("Maximum request count exceeded.")
        if self.max_request_count > self.request_rate * self.duration_seconds:
            raise ValueError("Maximum request count exceeds the authorized rate-duration budget.")
