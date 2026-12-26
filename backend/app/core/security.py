from __future__ import annotations

import logging
from collections.abc import Callable, Coroutine
from functools import lru_cache
from typing import Any, Literal

import jwt
from fastapi import Depends, Header
from jwt import PyJWKClient
from pydantic import BaseModel

from app.core.config import get_settings
from app.core.errors import ForbiddenError, ServiceUnconfiguredError, UnauthorizedError
from app.core.supabase import get_supabase_admin

logger = logging.getLogger("agnesflora.security")

AppRole = Literal["STUDENT", "TEACHER", "SUPER_ADMIN"]
VALID_ROLES: frozenset[str] = frozenset({"STUDENT", "TEACHER", "SUPER_ADMIN"})


class AuthenticatedUser(BaseModel):
    """Verified user identity resolved from Supabase JWT + authoritative DB profile."""

    user_id: str
    email: str
    full_name: str
    role: AppRole
    department_code: str | None = None
    register_number: str | None = None
    phone: str | None = None
    avatar_storage_path: str | None = None
    academic_year: str | None = None
    designation: str | None = None
    theme_preference: str = "system"
    notification_preferences: dict[str, bool] = {
        "push_enabled": True,
        "submission_updates": True,
        "app_updates": True,
        "announcements": True,
    }
    is_active: bool = True
    token_exp: int | None = None


@lru_cache(maxsize=4)
def _get_jwks_client(jwks_url: str) -> PyJWKClient:
    return PyJWKClient(jwks_url, cache_keys=True, lifespan=3600)


def verify_supabase_jwt(token: str) -> dict[str, Any]:
    """Cryptographically verifies a Supabase Auth access token.

    - Supports HS256 when SUPABASE_JWT_SECRET is provided.
    - Supports RS256 / ES256 via Supabase project JWKS endpoint.
    - Never skips signature verification and never trusts frontend-supplied role claims.
    """
    settings = get_settings()
    try:
        header = jwt.get_unverified_header(token)
    except jwt.PyJWTError as exc:
        raise UnauthorizedError("Malformed authentication token.") from exc

    alg = str(header.get("alg", ""))
    audience = settings.supabase_jwt_audience

    try:
        if alg == "HS256":
            if not settings.supabase_jwt_secret or settings.supabase_jwt_secret.startswith(
                "YOUR_"
            ):
                raise ServiceUnconfiguredError(
                    "authentication",
                    "SUPABASE_JWT_SECRET is required to verify HS256 Supabase tokens.",
                )
            claims = jwt.decode(
                token,
                settings.supabase_jwt_secret,
                algorithms=["HS256"],
                audience=audience,
                options={"require": ["exp", "sub"]},
            )
        elif alg in ("RS256", "ES256"):
            if not settings.supabase_url or settings.supabase_url.startswith("https://YOUR_"):
                raise ServiceUnconfiguredError(
                    "authentication",
                    "SUPABASE_URL is required to verify asymmetric JWKS tokens.",
                )
            jwks_url = f"{settings.supabase_url.rstrip('/')}/auth/v1/.well-known/jwks.json"
            signing_key = _get_jwks_client(jwks_url).get_signing_key_from_jwt(token)
            claims = jwt.decode(
                token,
                signing_key.key,
                algorithms=[alg],
                audience=audience,
                options={"require": ["exp", "sub"]},
            )
        else:
            raise UnauthorizedError(f"Unsupported token signing algorithm: {alg}")
    except jwt.ExpiredSignatureError as exc:
        raise UnauthorizedError("Authentication token has expired.", code="TOKEN_EXPIRED") from exc
    except jwt.InvalidTokenError as exc:
        raise UnauthorizedError("Invalid authentication token.", code="INVALID_TOKEN") from exc

    return claims


def extract_bearer_token(authorization: str | None) -> str:
    if not authorization:
        raise UnauthorizedError("Missing Authorization header.")
    parts = authorization.strip().split(" ", 1)
    if len(parts) != 2 or parts[0].lower() != "bearer" or not parts[1].strip():
        raise UnauthorizedError("Authorization header must use Bearer <token> format.")
    return parts[1].strip()


def load_authoritative_profile(user_id: str, token_exp: int | None = None) -> AuthenticatedUser:
    """Loads user role and active status directly from PostgreSQL profiles table.

    We NEVER trust role values supplied by headers, body, query params, or JWT metadata.
    """
    client = get_supabase_admin()
    response = (
        client.table("profiles")
        .select(
            "id, email, full_name, role_code, department_code, register_number, "
            "phone, avatar_storage_path, academic_year, designation, "
            "theme_preference, notification_preferences, is_active"
        )
        .eq("id", user_id)
        .limit(1)
        .execute()
    )
    rows = response.data or []
    if not rows:
        raise UnauthorizedError("User profile does not exist.", code="PROFILE_NOT_FOUND")
    row = rows[0]
    if not row.get("is_active", False):
        raise ForbiddenError(
            "Your account has been suspended. Contact the college administrator.",
            code="ACCOUNT_DEACTIVATED",
        )
    role_code = row.get("role_code")
    if role_code not in VALID_ROLES:
        raise ForbiddenError("Account has an invalid role assignment.", code="INVALID_ROLE")

    prefs = row.get("notification_preferences")
    return AuthenticatedUser(
        user_id=str(row["id"]),
        email=str(row["email"]),
        full_name=str(row["full_name"]),
        role=role_code,
        department_code=row.get("department_code"),
        register_number=row.get("register_number"),
        phone=row.get("phone"),
        avatar_storage_path=row.get("avatar_storage_path"),
        academic_year=row.get("academic_year"),
        designation=row.get("designation"),
        theme_preference=str(row.get("theme_preference") or "system"),
        notification_preferences=prefs if isinstance(prefs, dict) else {
            "push_enabled": True,
            "submission_updates": True,
            "app_updates": True,
            "announcements": True,
        },
        is_active=True,
        token_exp=token_exp,
    )


async def get_current_user(
    authorization: str | None = Header(default=None, alias="Authorization"),
) -> AuthenticatedUser:
    token = extract_bearer_token(authorization)
    claims = verify_supabase_jwt(token)
    user_id = str(claims.get("sub", "")).strip()
    if not user_id:
        raise UnauthorizedError("Token is missing subject claim.")
    exp = claims.get("exp")
    return load_authoritative_profile(user_id=user_id, token_exp=int(exp) if exp else None)


def require_roles(
    *allowed_roles: AppRole,
) -> Callable[..., Coroutine[Any, Any, AuthenticatedUser]]:
    """RBAC dependency enforcing backend role verification against PostgreSQL."""
    allowed_set = frozenset(allowed_roles)

    async def _guard(user: AuthenticatedUser = Depends(get_current_user)) -> AuthenticatedUser:
        if user.role not in allowed_set:
            allowed_list = ", ".join(sorted(allowed_set))
            raise ForbiddenError(
                f"This endpoint requires one of the following roles: {allowed_list}."
            )
        return user

    return _guard
