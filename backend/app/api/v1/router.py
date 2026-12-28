from __future__ import annotations

from fastapi import APIRouter

from app.api.v1.routes import (
    admin,
    ai,
    analytics,
    app_updates,
    auth,
    health,
    notifications,
    operations,
    plants,
    public_discovery,
    qr,
    security,
    student,
    teacher,
    teachers,
    users,
)

api_v1_router = APIRouter()
api_v1_router.include_router(health.router)
api_v1_router.include_router(auth.router)
api_v1_router.include_router(users.router)
api_v1_router.include_router(student.router)
api_v1_router.include_router(teacher.router)
api_v1_router.include_router(plants.router)
api_v1_router.include_router(public_discovery.router)
api_v1_router.include_router(ai.router)
api_v1_router.include_router(teachers.router)
api_v1_router.include_router(admin.router)
api_v1_router.include_router(analytics.router)
api_v1_router.include_router(qr.router)
api_v1_router.include_router(notifications.router)
api_v1_router.include_router(app_updates.router)
api_v1_router.include_router(operations.router)
api_v1_router.include_router(security.router)
