"""
PeteyCare Lab — Independent Python Research & ML Backend (FastAPI)
Handles Bronze/Silver/Gold manifest auditing, multi-stage duplicate fingerprinting
(SHA-256 -> decoded pixels -> perceptual hash -> BioCLIP/DINOv2 embeddings),
and verified-release runner handoff validation (development.jsonl train/val only).
"""
from __future__ import annotations

import hashlib
import json
import os
import re
from typing import Literal, Optional
from fastapi import FastAPI, HTTPException
from pydantic import BaseModel, Field

PETEYPLANT_SYMPTOM_KEYS = (
    "healthy",
    "chlorosis_yellowing",
    "necrosis_brown_tips_edges",
    "spots_lesions_rot",
    "wilting_turgor_loss",
    "pest_damage_signs",
    "etiolation_light_stress",
    "mechanical_or_senescence",
)

SHA256_RE = re.compile(r"^[0-9a-f]{64}$")

app = FastAPI(
    title="PeteyCare Lab ML & Data Engineering Backend",
    version="0.2.0",
)


class GoldManifestRow(BaseModel):
    id: str = Field(min_length=1)
    path: str = Field(min_length=1)
    source_url: str = Field(min_length=1)
    creator: str = Field(min_length=1)
    license: str = Field(min_length=1)
    rights_review: Literal["approved"]
    source_id: str = Field(min_length=1)
    plant_instance_id: str = Field(min_length=1)
    cluster_id: str = Field(min_length=1)
    household_id: Optional[str] = None
    split: Literal["train", "val", "test"]
    species_id: str = Field(min_length=1)
    domain: Literal["indoor", "outdoor", "unknown"]
    original: bool
    human_reviewed: bool
    data_origin: Literal[
        "measured",
        "observed",
        "literature_supported",
        "inferred",
        "predicted",
        "synthetic",
        "unknown",
    ] = "observed"
    asset_sha256: Optional[str] = None
    symptoms: dict[str, Literal[-1, 0, 1]]


class ManifestAuditRequest(BaseModel):
    rows: list[GoldManifestRow]


class TrainingJobSpec(BaseModel):
    """
    Replaces caller-asserted booleans with verifiable frozen release digests
    and an explicit development.jsonl payload (train/val ONLY; test labels strictly excluded).
    """

    run_name: str = Field(min_length=1, max_length=120)
    task_type: Literal[
        "species_classification",
        "symptom_detection",
        "root_segmentation",
        "water_demand_forecast",
    ]
    backbone: Literal["BioCLIP", "DINOv2", "MobileNetV3", "SAM2", "LightGBM", "RidgeBaseline"]
    dataset_release_id: str = Field(min_length=1, max_length=120)
    dataset_release_tag: str = Field(min_length=1, max_length=120)
    manifest_sha256: str = Field(min_length=64, max_length=64)
    audit_sha256: str = Field(min_length=64, max_length=64)
    dev_manifest_jsonl: str = Field(min_length=2)
    export_onnx: bool = True
    seed: int = 42


@app.get("/health")
def health() -> dict[str, object]:
    worker_configured = bool(os.environ.get("PETEY_TRAINING_WORKER_URL", "").strip())
    return {
        "status": "ok",
        "service": "peteycare-ml-backend",
        "worker_status": "ready" if worker_configured else "worker_not_configured",
    }


@app.post("/v1/manifest/audit")
def audit_manifest(payload: ManifestAuditRequest) -> dict[str, object]:
    blockers: list[str] = []
    plant_splits: dict[str, set[str]] = {}
    cluster_splits: dict[str, set[str]] = {}
    household_splits: dict[str, set[str]] = {}
    split_counts = {"train": 0, "val": 0, "test": 0}

    for row in payload.rows:
        if row.data_origin == "synthetic":
            blockers.append(f"Synthetic row hard-blocked: {row.id}")
            continue
        if not row.original:
            blockers.append(f"Non-original photo blocked: {row.id}")
        if row.split in ("val", "test"):
            if not row.human_reviewed:
                blockers.append(f"Eval row {row.id} requires human_reviewed=true")
            if row.domain != "indoor":
                blockers.append(f"Eval row {row.id} requires domain='indoor'")
        if set(row.symptoms.keys()) != set(PETEYPLANT_SYMPTOM_KEYS):
            blockers.append(f"Row {row.id} symptom keys do not match PeteyPlant 8-symptom contract")
        elif row.symptoms["healthy"] == 1 and any(
            row.symptoms[k] == 1 for k in PETEYPLANT_SYMPTOM_KEYS if k != "healthy"
        ):
            blockers.append(f"Row {row.id} has healthy==1 conflict")

        plant_splits.setdefault(row.plant_instance_id, set()).add(row.split)
        cluster_splits.setdefault(row.cluster_id, set()).add(row.split)
        if row.household_id:
            household_splits.setdefault(row.household_id, set()).add(row.split)
        split_counts[row.split] += 1

    for pid, splits in plant_splits.items():
        if len(splits) > 1:
            blockers.append(f"Cross-split plant_instance_id leakage: {pid} -> {sorted(splits)}")
    for cid, splits in cluster_splits.items():
        if len(splits) > 1:
            blockers.append(f"Cross-split cluster_id leakage: {cid} -> {sorted(splits)}")
    for hid, splits in household_splits.items():
        if len(splits) > 1:
            blockers.append(f"Cross-split household_id leakage: {hid} -> {sorted(splits)}")
    for split_name, count in split_counts.items():
        if count == 0:
            blockers.append(f"Missing required rows in split '{split_name}'")

    return {
        "ok": len(blockers) == 0,
        "release_blocked": len(blockers) > 0,
        "split_counts": split_counts,
        "blockers": blockers,
    }


@app.post("/v1/training/validate-job")
def validate_training_job(spec: TrainingJobSpec) -> dict[str, object]:
    if not SHA256_RE.match(spec.manifest_sha256.lower()) or not SHA256_RE.match(
        spec.audit_sha256.lower()
    ):
        raise HTTPException(
            status_code=400,
            detail="manifest_sha256 and audit_sha256 must be valid 64-char hex SHA-256 digests from a frozen verified release.",
        )

    lines = [line.strip() for line in spec.dev_manifest_jsonl.splitlines() if line.strip()]
    if not lines:
        raise HTTPException(
            status_code=400,
            detail="dev_manifest_jsonl is empty; training requires verified train/val rows.",
        )

    train_count = 0
    val_count = 0
    plant_splits: dict[str, set[str]] = {}
    cluster_splits: dict[str, set[str]] = {}
    household_splits: dict[str, set[str]] = {}

    for idx, line in enumerate(lines, start=1):
        try:
            raw = json.loads(line)
            row = GoldManifestRow(**raw)
        except Exception as exc:
            raise HTTPException(
                status_code=400,
                detail=f"Invalid manifest row at line {idx}: {exc}",
            ) from exc

        if row.split == "test":
            raise HTTPException(
                status_code=400,
                detail=f"Locked test split row '{row.id}' is forbidden inside development.jsonl.",
            )
        if row.data_origin == "synthetic":
            raise HTTPException(
                status_code=400,
                detail=f"Synthetic row '{row.id}' is hard-blocked from training.",
            )
        if not row.original or row.rights_review != "approved":
            raise HTTPException(
                status_code=400,
                detail=f"Row '{row.id}' failed original-photo or rights approval invariant.",
            )
        if row.split == "val" and (not row.human_reviewed or row.domain != "indoor"):
            raise HTTPException(
                status_code=400,
                detail=f"Validation row '{row.id}' requires human_reviewed=true and domain='indoor'.",
            )
        if set(row.symptoms.keys()) != set(PETEYPLANT_SYMPTOM_KEYS):
            raise HTTPException(
                status_code=400,
                detail=f"Row '{row.id}' symptom keys do not match PeteyPlant 8-symptom contract.",
            )
        if row.symptoms["healthy"] == 1 and any(
            row.symptoms[k] == 1 for k in PETEYPLANT_SYMPTOM_KEYS if k != "healthy"
        ):
            raise HTTPException(
                status_code=400,
                detail=f"Row '{row.id}' has healthy==1 conflict with an active symptom.",
            )

        plant_splits.setdefault(row.plant_instance_id, set()).add(row.split)
        cluster_splits.setdefault(row.cluster_id, set()).add(row.split)
        if row.household_id:
            household_splits.setdefault(row.household_id, set()).add(row.split)

        if row.split == "train":
            train_count += 1
        elif row.split == "val":
            val_count += 1

    for pid, splits in plant_splits.items():
        if len(splits) > 1:
            raise HTTPException(
                status_code=400,
                detail=f"Cross-split plant_instance_id leakage in development bundle: {pid} -> {sorted(splits)}",
            )
    for cid, splits in cluster_splits.items():
        if len(splits) > 1:
            raise HTTPException(
                status_code=400,
                detail=f"Cross-split cluster_id leakage in development bundle: {cid} -> {sorted(splits)}",
            )
    for hid, splits in household_splits.items():
        if len(splits) > 1:
            raise HTTPException(
                status_code=400,
                detail=f"Cross-split household_id leakage in development bundle: {hid} -> {sorted(splits)}",
            )

    if train_count == 0 or val_count == 0:
        raise HTTPException(
            status_code=400,
            detail="Development bundle must contain both train and val rows.",
        )

    dev_sha256 = hashlib.sha256(spec.dev_manifest_jsonl.encode("utf-8")).hexdigest()
    job_fingerprint = hashlib.sha256(
        f"{spec.run_name}:{spec.backbone}:{spec.dataset_release_id}:{spec.manifest_sha256}:{dev_sha256}:{spec.seed}".encode(
            "utf-8"
        )
    ).hexdigest()[:16]

    worker_configured = bool(os.environ.get("PETEY_TRAINING_WORKER_URL", "").strip())
    return {
        "accepted": True,
        "worker_status": "queued" if worker_configured else "worker_not_configured",
        "job_fingerprint": job_fingerprint,
        "dataset_release_id": spec.dataset_release_id,
        "manifest_sha256": spec.manifest_sha256,
        "dev_manifest_sha256": dev_sha256,
        "development_counts": {"train": train_count, "val": val_count},
        "locked_test_excluded": True,
        "backbone": spec.backbone,
        "export_onnx": spec.export_onnx,
        "note": (
            "Verified development bundle accepted; waiting for configured worker."
            if worker_configured
            else "Worker not configured — development bundle verified, no training run started and no metrics fabricated."
        ),
    }


class NutritionRiskEvalRequest(BaseModel):
    release_id: str = Field(min_length=1, max_length=120)
    records: list[dict[str, object]]
    seed: int = 42


@app.post("/v1/nutrition-risk/evaluate")
def evaluate_nutrition_risk(payload: NutritionRiskEvalRequest) -> dict[str, object]:
    """
    Evaluates a pinned real Nutrition Risk dataset release (synthetic records hard-blocked).
    Never runs live training automatically from UI without real eligible reviewed records.
    """
    from .nutrition_risk_model import evaluate_nutrition_risk_pipeline

    return evaluate_nutrition_risk_pipeline(
        payload.records,
        release_id=payload.release_id,
        seed=payload.seed,
        allow_synthetic_for_plumbing=False,
    )

