from __future__ import annotations

from typing import Any


def audit_plant_data_quality(
    plants: list[dict[str, Any]],
    image_plant_ids: set[str],
) -> list[dict[str, Any]]:
    """Rule-based botanical data-quality engine flagging real record issues without auto-edits."""
    issues: list[dict[str, Any]] = []
    sci_counts: dict[str, list[dict[str, Any]]] = {}

    for p in plants:
        pid = str(p.get("id") or "")
        code = str(p.get("permanent_code") or p.get("accession_code") or "")
        name = str(p.get("common_name") or "")
        sci = str(p.get("scientific_name") or "").strip()

        if not sci:
            issues.append(
                {
                    "id": f"dq-{pid}-sci",
                    "plant_id": pid,
                    "plant_code": code,
                    "common_name": name,
                    "issue_code": "MISSING_SCIENTIFIC_NAME",
                    "severity": "REQUIRES_REVIEW",
                    "message": f"{name or code} is missing a scientific binomial name.",
                    "recommendation": "Verify and add the binomial scientific name manually.",
                    "status": "OPEN",
                }
            )
        else:
            sci_counts.setdefault(sci.lower(), []).append(p)

        if not p.get("taxonomy_id"):
            issues.append(
                {
                    "id": f"dq-{pid}-tax",
                    "plant_id": pid,
                    "plant_code": code,
                    "common_name": name,
                    "issue_code": "MISSING_TAXONOMY",
                    "severity": "WARNING",
                    "message": f"{name} is not linked to a taxonomy reference record.",
                    "recommendation": "Assign the verified Family/Genus/Species taxonomy record.",
                    "status": "OPEN",
                }
            )

        if pid and pid not in image_plant_ids:
            issues.append(
                {
                    "id": f"dq-{pid}-img",
                    "plant_id": pid,
                    "plant_code": code,
                    "common_name": name,
                    "issue_code": "MISSING_PHOTO",
                    "severity": "WARNING",
                    "message": f"{name} has no approved public photograph.",
                    "recommendation": "Upload a clear, well-lit photograph to plant-images.",
                    "status": "OPEN",
                }
            )

        if not str(p.get("description") or "").strip():
            issues.append(
                {
                    "id": f"dq-{pid}-desc",
                    "plant_id": pid,
                    "plant_code": code,
                    "common_name": name,
                    "issue_code": "MISSING_DESCRIPTION",
                    "severity": "INFO",
                    "message": f"{name} has no general botanical description.",
                    "recommendation": "Add a concise verified botanical description.",
                    "status": "OPEN",
                }
            )

        lat = p.get("latitude")
        lon = p.get("longitude")
        if (lat is not None and (float(lat) < -90 or float(lat) > 90)) or (
            lon is not None and (float(lon) < -180 or float(lon) > 180)
        ):
            issues.append(
                {
                    "id": f"dq-{pid}-coords",
                    "plant_id": pid,
                    "plant_code": code,
                    "common_name": name,
                    "issue_code": "INVALID_COORDINATES",
                    "severity": "REQUIRES_REVIEW",
                    "message": f"{name} has out-of-range GPS coordinates.",
                    "recommendation": "Re-survey coordinates or clear invalid values.",
                    "status": "OPEN",
                }
            )

    for sci_lower, matches in sci_counts.items():
        if len(matches) > 1:
            for p in matches:
                pid = str(p.get("id") or "")
                issues.append(
                    {
                        "id": f"dq-{pid}-dup",
                        "plant_id": pid,
                        "plant_code": str(p.get("permanent_code") or p.get("accession_code") or ""),
                        "common_name": str(p.get("common_name") or ""),
                        "issue_code": "DUPLICATE_SCIENTIFIC_NAME",
                        "severity": "INFO",
                        "message": (
                            f"Multiple specimens share '{sci_lower}' ({len(matches)} records)."
                        ),
                        "recommendation": (
                            "Confirm whether these are distinct individual campus specimens."
                        ),
                        "status": "OPEN",
                    }
                )

    return issues
