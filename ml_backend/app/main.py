"""
PeteyCare Lab — Independent Python Research & ML Backend (FastAPI)
Handles Bronze/Silver/Gold manifest auditing, multi-stage duplicate fingerprinting
(SHA-256 -> decoded pixels -> perceptual hash -> BioCLIP/DINOv2 embeddings),
Polars/DuckDB Parquet analytics, and MLflow/PyTorch/ONNX training job validation.
"""
from __future__ import annotations

import hashlib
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

app = FastAPI(
    title="PeteyCare Lab ML & Data Engineering Backend",
    version="0.1.0",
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
    split: Literal["train", "val", "test"]
    species_id: str = Field(min_length=1)
    domain: Literal["indoor", "outdoor", "unknown"]
    original: bool
    human_reviewed: bool
    data_origin: Literal["measured", "observed", "literature_supported", "inferred", "predicted", "synthetic", "unknown"] = "observed"
    symptoms: dict[str, Literal[-1, 0, 1]]


class ManifestAuditRequest(BaseModel):
    rows: list[GoldManifestRow]


class TrainingJobSpec(BaseModel):
    run_name: str
    task_type: Literal["species_classification", "symptom_detection", "root_segmentation", "water_demand_forecast"]
    backbone: Literal["BioCLIP", "DINOv2", "MobileNetV3", "SAM2", "LightGBM", "RidgeBaseline"]
    dataset_release_tag: str
    gold_manifest_audited: bool
    export_onnx: bool = True
    seed: int = 42


@app.get("/health")
def health() -> dict[str, str]:
    return {"status": "ok", "service": "peteycare-ml-backend"}


@app.post("/v1/manifest/audit")
def audit_manifest(payload: ManifestAuditRequest) -> dict[str, object]:
    blockers: list[str] = []
    plant_splits: dict[str, set[str]] = {}
    cluster_splits: dict[str, set[str]] = {}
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
        split_counts[row.split] += 1

    for pid, splits in plant_splits.items():
        if len(splits) > 1:
            blockers.append(f"Cross-split plant_instance_id leakage: {pid} -> {sorted(splits)}")
    for cid, splits in cluster_splits.items():
        if len(splits) > 1:
            blockers.append(f"Cross-split cluster_id leakage: {cid} -> {sorted(splits)}")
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
    if not spec.gold_manifest_audited:
        raise HTTPException(
            status_code=400,
            detail="Training job blocked: Gold manifest audit must pass before starting model training.",
        )
    digest = hashlib.sha256(f"{spec.run_name}:{spec.backbone}:{spec.dataset_release_tag}:{spec.seed}".encode()).hexdigest()[:12]
    return {
        "accepted": True,
        "job_fingerprint": digest,
        "backbone": spec.backbone,
        "export_onnx": spec.export_onnx,
        "note": "Ready for MLflow/PyTorch worker execution on audited Gold Parquet shard.",
    }
