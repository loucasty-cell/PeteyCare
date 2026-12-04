"""
PeteyCare Lab — Nutrition Risk Research Tabular MLP & Baseline Trainer

Pure standard-library Python 3.11 implementation (zero GPU / external ML stack required)
for reproducible Lab research evaluation of reviewer-defined adverse follow-up after feeding.

Hard scientific invariants:
1. Decision-time predictors ONLY — follow-up fields, post-feed readings, household IDs,
   plant IDs, case IDs, and deterministic policy outputs are forbidden as inputs.
2. Unknown categoricals map to an explicit 'unknown' bucket; missing numeric measurements
   produce explicit missingness indicators (never silently becoming unflagged 0 or -1).
3. Incompatible lab measurement matrices (e.g., inflow vs substrate_extract), uncalibrated
   readings, or non-mS/cm units are rejected.
4. Grouped splits by connected components of (household_id, plant_instance_id); zero overlap.
5. Preprocessing fits strictly on training rows only.
6. Calibration (Platt sigmoid scaling) fits strictly on development validation logits.
7. Abstains with 'insufficient_evidence' or 'out_of_supported_scope' when required inputs
   are missing or outside supported scope; never outputs a dose or care directive.
8. Synthetic fixtures are isolated to plumbing tests and hard-blocked from research releases.
"""
from __future__ import annotations

import hashlib
import json
import math
import random
from dataclasses import dataclass
from typing import Any, Literal, Optional, Sequence

FEATURE_SCHEMA_VERSION = "nutrition-risk-features-1.0.0"
LABEL_SCHEMA_VERSION = "nutrition-risk-adverse-followup-1.0.0"
MIN_OBSERVATION_DAYS = 14.0
MAX_OBSERVATION_DAYS = 42.0
MIN_HOLDOUT_GROUPS = 6
MIN_HOLDOUT_ADVERSE_GROUPS = 2

SUPPORTED_SPECIES_GROUPS = ("golden-pothos", "snake-plant")

# Exact ordered categorical schema (every categorical includes explicit 'unknown')
CATEGORICAL_SCHEMA: tuple[tuple[str, tuple[str, ...]], ...] = (
    ("species_group", ("golden-pothos", "snake-plant", "other_confirmed", "unknown")),
    ("light_level", ("bright_indirect", "moderate", "low_dim", "unknown")),
    ("growth_stage", ("active_new_growth", "steady_no_new_growth", "dormant_or_low_season", "unknown")),
    ("moisture_trend", ("normal_drydown", "repeatedly_wet", "standing_water", "very_dry", "unknown")),
    ("drainage_state", ("open_drainage", "no_drainage", "unknown")),
    ("root_history", ("healthy_observed", "potbound_observed", "odor_or_soft_roots", "uninspected", "unknown")),
    ("salt_crust_on_surface", ("yes", "no", "unknown")),
    ("leaf_tip_burn_baseline", ("yes", "no", "unknown")),
    ("substrate_age_category", ("fresh_mix", "mature_mix", "compacted_or_degraded", "unknown")),
    ("last_fed_state", ("never_fed", "known", "unknown")),
    ("active_starter_or_controlled_release", ("yes", "no", "unknown")),
    ("proposed_product_category", ("liquid_indoor", "slow_release", "unknown")),
)

NUMERIC_FEATURES: tuple[str, ...] = (
    "pot_volume_l",
    "paired_ec_delta_ms_cm",
)

# Forbidden keys that must NEVER appear inside predictor dicts
FORBIDDEN_PREDICTOR_KEYS: frozenset[str] = frozenset(
    {
        "household_id",
        "plant_instance_id",
        "specimen_id",
        "case_id",
        "owner_uid",
        "adverse_outcome",
        "reviewer_verdict",
        "followup_observed_at",
        "followup_notes",
        "new_growth_change",
        "tip_burn_or_decline",
        "post_feed_ec",
        "post_feed_ph",
        "post_feed_moisture",
        "policy_action",
        "uptake_efficiency_pct",
        "simulated_npk",
    }
)


def _canonical_sha256(obj: Any) -> str:
    encoded = json.dumps(obj, sort_keys=True, separators=(",", ":"), ensure_ascii=True).encode("utf-8")
    return hashlib.sha256(encoded).hexdigest()


def _sigmoid(z: float) -> float:
    if z >= 35.0:
        return 1.0 - 1e-15
    if z <= -35.0:
        return 1e-15
    return 1.0 / (1.0 + math.exp(-z))


def _clamp_prob(p: float) -> float:
    return max(1e-7, min(1.0 - 1e-7, p))


def extract_compatible_paired_ec_delta(
    lab_measurements: Optional[Sequence[dict[str, Any]]],
) -> tuple[Optional[float], Optional[str]]:
    """
    Validates optional Lab EC measurements at decision time.
    Returns (delta_ms_cm, error_code_or_none).
    - Rejects incompatible matrices (e.g., inflow paired with substrate_extract).
    - Rejects unsupported units (only 'mS/cm' permitted).
    - Rejects uncalibrated readings.
    - Returns (None, None) when no measurements are supplied.
    """
    if not lab_measurements:
        return None, None

    inflow_vals: list[float] = []
    runoff_vals: list[float] = []
    saw_extract = False

    for m in lab_measurements:
        if not isinstance(m, dict):
            return None, "INVALID_MEASUREMENT_RECORD"
        unit = m.get("unit", "mS/cm")
        if unit != "mS/cm":
            return None, f"INCOMPATIBLE_UNIT:{unit}"
        if not m.get("calibrated", False):
            return None, "UNCALIBRATED_MEASUREMENT"
        matrix = m.get("matrix")
        if matrix not in ("inflow", "runoff", "substrate_extract"):
            return None, f"UNSUPPORTED_MATRIX:{matrix}"
        ec = m.get("ec_ms_cm")
        if ec is None:
            continue
        if not isinstance(ec, (int, float)) or not math.isfinite(ec) or ec < 0.0 or ec > 20.0:
            return None, "EC_OUT_OF_PHYSICAL_RANGE"
        if matrix == "inflow":
            inflow_vals.append(float(ec))
        elif matrix == "runoff":
            runoff_vals.append(float(ec))
        elif matrix == "substrate_extract":
            saw_extract = True

    if saw_extract and (inflow_vals or runoff_vals):
        return None, "INCOMPATIBLE_MEASUREMENT_MATRICES"
    if saw_extract and not inflow_vals and not runoff_vals:
        return None, "SINGLE_MATRIX_EXTRACT_NOT_PAIRED"
    if inflow_vals and runoff_vals:
        return round(runoff_vals[-1] - inflow_vals[-1], 4), None
    if inflow_vals or runoff_vals:
        return None, "INCOMPLETE_EC_PAIR"
    return None, None


def validate_decision_time_predictors(raw: dict[str, Any]) -> tuple[bool, Optional[str], dict[str, Any]]:
    """
    Strict validator ensuring ONLY permitted decision-time predictors enter the feature pipeline.
    Hard-rejects follow-up fields, post-feed readings, household/plant/case IDs, or simulator values.
    """
    if not isinstance(raw, dict):
        return False, "INVALID_PREDICTOR_DICT", {}

    leaked = [
        k
        for k in raw.keys()
        if k in FORBIDDEN_PREDICTOR_KEYS
        or k.startswith("followup_")
        or k.startswith("post_feed_")
        or k.startswith("simulated_")
        or k.startswith("nutrition_policy_")
    ]
    if leaked:
        return False, f"LEAKED_FORBIDDEN_PREDICTOR:{','.join(sorted(leaked))}", {}

    # Validate pot volume unit if provided
    pot_vol_unit = raw.get("pot_volume_unit", "L")
    if pot_vol_unit != "L":
        return False, f"INCOMPATIBLE_POT_VOLUME_UNIT:{pot_vol_unit}", {}
    pot_vol = raw.get("pot_volume_l")
    if pot_vol is not None:
        if not isinstance(pot_vol, (int, float)) or not math.isfinite(pot_vol) or pot_vol <= 0.0 or pot_vol > 500.0:
            return False, "INVALID_POT_VOLUME_L", {}

    ec_delta, ec_err = extract_compatible_paired_ec_delta(raw.get("lab_measurements"))
    if ec_err is not None:
        return False, ec_err, {}

    clean: dict[str, Any] = {
        "species_group": raw.get("species_group", "unknown"),
        "species_confirmed": bool(raw.get("species_confirmed", False)),
        "domain": raw.get("domain", "unknown"),
        "light_level": raw.get("light_level", "unknown"),
        "growth_stage": raw.get("growth_stage", "unknown"),
        "moisture_trend": raw.get("moisture_trend", "unknown"),
        "drainage_state": raw.get("drainage_state", "unknown"),
        "root_history": raw.get("root_history", "unknown"),
        "salt_crust_on_surface": raw.get("salt_crust_on_surface", "unknown"),
        "leaf_tip_burn_baseline": raw.get("leaf_tip_burn_baseline", "unknown"),
        "substrate_age_category": raw.get("substrate_age_category", "unknown"),
        "last_fed_state": raw.get("last_fed_state", "unknown"),
        "active_starter_or_controlled_release": raw.get("active_starter_or_controlled_release", "unknown"),
        "proposed_action": raw.get("proposed_action", "unknown"),
        "proposed_product_category": raw.get("proposed_product_category", "unknown"),
        "pot_volume_l": float(pot_vol) if pot_vol is not None else None,
        "paired_ec_delta_ms_cm": ec_delta,
    }
    return True, None, clean


def check_inference_scope(clean: dict[str, Any]) -> tuple[Literal["supported", "insufficient_evidence", "out_of_supported_scope"], Optional[str]]:
    """
    Determines whether a decision-time observation is inside the supported scope
    and has sufficient required features to score, or must abstain.
    """
    if clean.get("domain") != "indoor":
        return "out_of_supported_scope", "Only indoor container specimens are inside supported scope."
    if not clean.get("species_confirmed"):
        return "out_of_supported_scope", "Unconfirmed species is out of supported scope."
    if clean.get("species_group") not in SUPPORTED_SPECIES_GROUPS:
        return "out_of_supported_scope", (
            f"Species group '{clean.get('species_group')}' is outside pilot-supported species "
            f"({', '.join(SUPPORTED_SPECIES_GROUPS)})."
        )
    if clean.get("proposed_action") != "fed":
        return "out_of_supported_scope", "Risk model applies only to documented proposed feeding events."
    if clean.get("proposed_product_category") not in ("liquid_indoor", "slow_release"):
        return "insufficient_evidence", "Pre-outcome product category must be declared before estimating post-feed risk."

    required_fields = ("drainage_state", "moisture_trend", "light_level", "growth_stage")
    missing_req = [f for f in required_fields if clean.get(f) in (None, "", "unknown")]
    if len(missing_req) >= 2:
        return "insufficient_evidence", f"Missing required decision-time observations: {', '.join(missing_req)}."

    return "supported", None


def validate_record_eligibility(
    record: dict[str, Any],
    *,
    allow_synthetic_for_plumbing: bool = False,
) -> tuple[bool, Optional[str], Optional[int]]:
    """
    Validates a full research record for eligibility into Nutrition Risk datasets.
    Returns (eligible, rejection_reason, binary_label_0_or_1).
    Unknown/unobserved outcomes are NEVER filled with 0.
    """
    data_origin = record.get("data_origin", "unknown")
    if data_origin == "synthetic" and not allow_synthetic_for_plumbing:
        return False, "SYNTHETIC_BLOCKED_FROM_RESEARCH", None
    if data_origin not in ("observed", "measured") and not (allow_synthetic_for_plumbing and data_origin == "synthetic"):
        return False, f"INVALID_DATA_ORIGIN:{data_origin}", None

    if record.get("action_taken") != "fed":
        return False, "NO_DOCUMENTED_FEED_INTERVENTION", None

    if not record.get("plant_instance_id") or not record.get("household_id"):
        return False, "MISSING_GROUPING_IDENTIFIERS", None

    if record.get("unobserved", False):
        return False, "UNKNOWN_OUTCOME_UNOBSERVED", None

    obs_days = record.get("followup_window_days")
    if not isinstance(obs_days, (int, float)) or not math.isfinite(obs_days):
        return False, "MISSING_OBSERVATION_WINDOW", None
    if obs_days < MIN_OBSERVATION_DAYS or obs_days > MAX_OBSERVATION_DAYS:
        return False, "OUTSIDE_OBSERVATION_WINDOW_14_42D", None

    verdict = record.get("reviewer_verdict")
    if verdict == "adverse":
        label = 1
    elif verdict == "no_adverse":
        label = 0
    else:
        return False, "UNKNOWN_OUTCOME_MISSING_REVIEWER_VERDICT", None

    ok_pred, pred_err, clean = validate_decision_time_predictors(record.get("predictors", {}))
    if not ok_pred:
        return False, pred_err, None

    scope_status, scope_msg = check_inference_scope(clean)
    if scope_status != "supported":
        return False, f"SCOPE_REJECTED:{scope_status}:{scope_msg}", None

    return True, None, label


def build_feature_order() -> list[str]:
    """Deterministic versioned vector order with explicit unknown buckets & missingness indicators."""
    order: list[str] = []
    for field_name, categories in CATEGORICAL_SCHEMA:
        for cat in categories:
            order.append(f"cat:{field_name}={cat}")
    for num_name in NUMERIC_FEATURES:
        order.append(f"num:{num_name}_z")
        order.append(f"miss:{num_name}_is_missing")
    return order


@dataclass
class FeaturePreprocessor:
    schema_version: str
    feature_order: list[str]
    numeric_means: dict[str, float]
    numeric_stds: dict[str, float]
    fitted_on_train_count: int
    preprocessing_sha256: str

    @classmethod
    def fit_on_train(cls, train_clean_predictors: Sequence[dict[str, Any]]) -> "FeaturePreprocessor":
        """Fits numeric imputation/scaling parameters STRICTLY on training rows only."""
        if not train_clean_predictors:
            raise ValueError("Cannot fit FeaturePreprocessor on empty training rows.")
        order = build_feature_order()
        means: dict[str, float] = {}
        stds: dict[str, float] = {}

        for num_name in NUMERIC_FEATURES:
            vals = [float(p[num_name]) for p in train_clean_predictors if p.get(num_name) is not None]
            if vals:
                mean = sum(vals) / len(vals)
                var = sum((v - mean) ** 2 for v in vals) / len(vals)
                std = math.sqrt(var) if var > 1e-12 else 1.0
            else:
                mean = 0.0
                std = 1.0
            means[num_name] = round(mean, 8)
            stds[num_name] = round(std, 8)

        payload = {
            "schema_version": FEATURE_SCHEMA_VERSION,
            "feature_order": order,
            "numeric_means": means,
            "numeric_stds": stds,
            "fitted_on_train_count": len(train_clean_predictors),
        }
        return cls(
            schema_version=FEATURE_SCHEMA_VERSION,
            feature_order=order,
            numeric_means=means,
            numeric_stds=stds,
            fitted_on_train_count=len(train_clean_predictors),
            preprocessing_sha256=_canonical_sha256(payload),
        )

    def transform_one(self, clean: dict[str, Any]) -> list[float]:
        """
        Maps a validated decision-time predictor dict to the fixed-order feature vector.
        - Unknown / unrecognized categoricals go strictly into the '=unknown' one-hot slot.
        - Missing numeric values get z=0.0 paired with is_missing=1.0 (present values get is_missing=0.0).
        """
        vec: list[float] = []
        for field_name, categories in CATEGORICAL_SCHEMA:
            raw_val = clean.get(field_name)
            chosen = raw_val if raw_val in categories else "unknown"
            for cat in categories:
                vec.append(1.0 if chosen == cat else 0.0)

        for num_name in NUMERIC_FEATURES:
            val = clean.get(num_name)
            if val is None:
                vec.append(0.0)  # centered mean placeholder
                vec.append(1.0)  # explicit missingness indicator!
            else:
                z = (float(val) - self.numeric_means[num_name]) / self.numeric_stds[num_name]
                vec.append(z)
                vec.append(0.0)
        return vec

    def to_dict(self) -> dict[str, Any]:
        return {
            "schema_version": self.schema_version,
            "feature_order": self.feature_order,
            "numeric_means": self.numeric_means,
            "numeric_stds": self.numeric_stds,
            "fitted_on_train_count": self.fitted_on_train_count,
            "preprocessing_sha256": self.preprocessing_sha256,
        }


def build_grouped_splits(
    records: Sequence[dict[str, Any]],
    *,
    seed: int = 42,
    train_ratio: float = 0.6,
    val_ratio: float = 0.2,
) -> dict[str, list[dict[str, Any]]]:
    """
    Groups records by connected components of (household_id, plant_instance_id) so that
    neither a plant nor a household can EVER cross train, val, or locked test splits.
    """
    n = len(records)
    parent = list(range(n))

    def find(i: int) -> int:
        while parent[i] != i:
            parent[i] = parent[parent[i]]
            i = parent[i]
        return i

    def union(a: int, b: int) -> None:
        ra, rb = find(a), find(b)
        if ra != rb:
            parent[rb] = ra

    by_household: dict[str, int] = {}
    by_plant: dict[str, int] = {}

    for i, rec in enumerate(records):
        hh = str(rec["household_id"])
        pl = str(rec["plant_instance_id"])
        if hh in by_household:
            union(i, by_household[hh])
        else:
            by_household[hh] = i
        if pl in by_plant:
            union(i, by_plant[pl])
        else:
            by_plant[pl] = i

    components: dict[int, list[dict[str, Any]]] = {}
    for i, rec in enumerate(records):
        root = find(i)
        components.setdefault(root, []).append(rec)

    # Deterministic ordering by stable component key then seeded shuffle
    comp_items = sorted(
        components.values(),
        key=lambda grp: sorted(str(r.get("case_id", "")) for r in grp)[0],
    )
    rng = random.Random(seed)
    rng.shuffle(comp_items)

    # Stratify components by whether they contain any adverse case
    adverse_comps = [c for c in comp_items if any(r.get("reviewer_verdict") == "adverse" for r in c)]
    benign_comps = [c for c in comp_items if not any(r.get("reviewer_verdict") == "adverse" for r in c)]

    splits: dict[str, list[dict[str, Any]]] = {"train": [], "val": [], "test": []}

    def assign_bucket(bucket: list[list[dict[str, Any]]]) -> None:
        total = len(bucket)
        if total == 0:
            return
        n_test = max(1, round(total * (1.0 - train_ratio - val_ratio))) if total >= 3 else (1 if total == 2 else 0)
        n_val = max(1, round(total * val_ratio)) if total >= 3 else 0
        n_train = max(1, total - n_test - n_val)
        while n_train + n_val + n_test > total:
            if n_val > 1:
                n_val -= 1
            elif n_test > 1:
                n_test -= 1
            else:
                n_train -= 1
        for grp in bucket[:n_train]:
            splits["train"].extend(grp)
        for grp in bucket[n_train : n_train + n_val]:
            splits["val"].extend(grp)
        for grp in bucket[n_train + n_val :]:
            splits["test"].extend(grp)

    assign_bucket(adverse_comps)
    assign_bucket(benign_comps)
    return splits


def verify_no_group_overlap(splits: dict[str, list[dict[str, Any]]]) -> list[str]:
    """Asserts zero household_id or plant_instance_id overlap across splits."""
    errors: list[str] = []
    hh_map: dict[str, set[str]] = {}
    pl_map: dict[str, set[str]] = {}
    for split_name, rows in splits.items():
        for rec in rows:
            hh_map.setdefault(str(rec["household_id"]), set()).add(split_name)
            pl_map.setdefault(str(rec["plant_instance_id"]), set()).add(split_name)
    for hh, sp in hh_map.items():
        if len(sp) > 1:
            errors.append(f"Household overlap: {hh} in {sorted(sp)}")
    for pl, sp in pl_map.items():
        if len(sp) > 1:
            errors.append(f"Plant overlap: {pl} in {sorted(sp)}")
    return errors


@dataclass
class PlattCalibrator:
    """Fits p = sigmoid(a * logit + b) strictly on development validation logits."""
    a: float = 1.0
    b: float = 0.0
    fitted_on_val_count: int = 0

    @classmethod
    def fit(cls, val_logits: Sequence[float], val_labels: Sequence[int]) -> "PlattCalibrator":
        if len(val_logits) < 2 or len(set(val_labels)) < 2:
            return cls(a=1.0, b=0.0, fitted_on_val_count=len(val_logits))

        a = 1.0
        b = 0.0
        lr = 0.08
        l2 = 1e-3
        n = float(len(val_logits))
        for _ in range(300):
            ga = 0.0
            gb = 0.0
            for z, y in zip(val_logits, val_labels):
                p = _sigmoid(a * z + b)
                diff = p - float(y)
                ga += diff * z
                gb += diff
            a -= lr * (ga / n + l2 * (a - 1.0))
            b -= lr * (gb / n + l2 * b)
            # Keep monotone positive slope
            a = max(0.05, min(5.0, a))
        return cls(a=round(a, 6), b=round(b, 6), fitted_on_val_count=len(val_logits))

    def predict_proba(self, logit: float) -> float:
        return _sigmoid(self.a * logit + self.b)

    def to_dict(self) -> dict[str, Any]:
        return {
            "method": "platt_sigmoid_on_val",
            "a": self.a,
            "b": self.b,
            "fitted_on_val_count": self.fitted_on_val_count,
        }


class BaseRateModel:
    def __init__(self, prevalence: float) -> None:
        self.prevalence = _clamp_prob(prevalence)

    @classmethod
    def fit(cls, train_labels: Sequence[int]) -> "BaseRateModel":
        prev = sum(train_labels) / len(train_labels) if train_labels else 0.5
        return cls(prevalence=prev)

    def predict_proba(self, _x: Sequence[float]) -> float:
        return self.prevalence


class LogisticRegressionModel:
    """L2-regularized logistic regression baseline over identical permitted inputs."""

    def __init__(
        self,
        weights: list[float],
        bias: float,
        calibrator: PlattCalibrator,
        seed: int,
    ) -> None:
        self.weights = weights
        self.bias = bias
        self.calibrator = calibrator
        self.seed = seed

    @classmethod
    def fit(
        cls,
        x_train: Sequence[Sequence[float]],
        y_train: Sequence[int],
        x_val: Sequence[Sequence[float]],
        y_val: Sequence[int],
        *,
        seed: int = 42,
        lr: float = 0.12,
        l2: float = 0.02,
        epochs: int = 350,
    ) -> "LogisticRegressionModel":
        dim = len(x_train[0])
        w = [0.0] * dim
        b = 0.0
        n = float(len(x_train))

        for _ in range(epochs):
            gw = [0.0] * dim
            gb = 0.0
            for xi, yi in zip(x_train, y_train):
                z = sum(wj * xj for wj, xj in zip(w, xi)) + b
                diff = _sigmoid(z) - float(yi)
                for j in range(dim):
                    gw[j] += diff * xi[j]
                gb += diff
            for j in range(dim):
                w[j] -= lr * (gw[j] / n + l2 * w[j])
            b -= lr * (gb / n)

        val_logits = [sum(wj * xj for wj, xj in zip(w, xi)) + b for xi in x_val]
        cal = PlattCalibrator.fit(val_logits, y_val)
        return cls(weights=w, bias=b, calibrator=cal, seed=seed)

    def forward_logit(self, x: Sequence[float]) -> float:
        return sum(wj * xj for wj, xj in zip(self.weights, x)) + self.bias

    def predict_proba(self, x: Sequence[float]) -> float:
        return self.calibrator.predict_proba(self.forward_logit(x))

    def artifact_dict(self, preprocessor: FeaturePreprocessor) -> dict[str, Any]:
        core = {
            "model_family": "logistic_regression_baseline",
            "schema_version": preprocessor.schema_version,
            "label_schema_version": LABEL_SCHEMA_VERSION,
            "preprocessing_sha256": preprocessor.preprocessing_sha256,
            "seed": self.seed,
            "architecture": {
                "input_dim": len(preprocessor.feature_order),
                "hidden_layers": [],
                "output_dim": 1,
                "output_activation": "logit_platt_calibrated",
            },
            "weights": [round(v, 6) for v in self.weights],
            "bias": round(self.bias, 6),
            "calibration": self.calibrator.to_dict(),
        }
        core["model_artifact_sha256"] = _canonical_sha256(core)
        return core


class TabularMLPModel:
    """
    Starter Tabular Multilayer Perceptron:
      Input -> Dense(32) -> ReLU -> Dense(16) -> ReLU -> Dense(1 logit)
    Width choices (32, 16) are starter defaults, NOT claims of architectural optimality.
    """

    def __init__(
        self,
        w1: list[list[float]],
        b1: list[float],
        w2: list[list[float]],
        b2: list[float],
        w3: list[float],
        b3: float,
        calibrator: PlattCalibrator,
        seed: int,
        hidden_widths: tuple[int, int] = (32, 16),
    ) -> None:
        self.w1 = w1
        self.b1 = b1
        self.w2 = w2
        self.b2 = b2
        self.w3 = w3
        self.b3 = b3
        self.calibrator = calibrator
        self.seed = seed
        self.hidden_widths = hidden_widths

    @classmethod
    def fit(
        cls,
        x_train: Sequence[Sequence[float]],
        y_train: Sequence[int],
        x_val: Sequence[Sequence[float]],
        y_val: Sequence[int],
        *,
        seed: int = 42,
        hidden_widths: tuple[int, int] = (32, 16),
        lr: float = 0.015,
        l2: float = 0.01,
        epochs: int = 160,
    ) -> "TabularMLPModel":
        rng = random.Random(seed)
        d_in = len(x_train[0])
        h1, h2 = hidden_widths

        def he_matrix(rows: int, cols: int) -> list[list[float]]:
            scale = math.sqrt(2.0 / max(1, cols))
            return [[rng.gauss(0.0, scale) for _ in range(cols)] for _ in range(rows)]

        w1 = he_matrix(h1, d_in)
        b1 = [0.0] * h1
        w2 = he_matrix(h2, h1)
        b2 = [0.0] * h2
        w3 = [rng.gauss(0.0, math.sqrt(1.0 / h2)) for _ in range(h2)]
        b3 = 0.0

        # Adam state buffers
        m_w1 = [[0.0] * d_in for _ in range(h1)]
        v_w1 = [[0.0] * d_in for _ in range(h1)]
        m_b1 = [0.0] * h1
        v_b1 = [0.0] * h1
        m_w2 = [[0.0] * h1 for _ in range(h2)]
        v_w2 = [[0.0] * h1 for _ in range(h2)]
        m_b2 = [0.0] * h2
        v_b2 = [0.0] * h2
        m_w3 = [0.0] * h2
        v_w3 = [0.0] * h2
        m_b3 = 0.0
        v_b3 = 0.0

        beta1, beta2, eps = 0.9, 0.999, 1e-8
        n = float(len(x_train))

        best_val_loss = float("inf")
        best_params = None

        for step in range(1, epochs + 1):
            gw1 = [[0.0] * d_in for _ in range(h1)]
            gb1 = [0.0] * h1
            gw2 = [[0.0] * h1 for _ in range(h2)]
            gb2 = [0.0] * h2
            gw3 = [0.0] * h2
            gb3 = 0.0

            for xi, yi in zip(x_train, y_train):
                # Forward
                z1 = [sum(w1[u][j] * xi[j] for j in range(d_in)) + b1[u] for u in range(h1)]
                a1 = [v if v > 0.0 else 0.0 for v in z1]
                z2 = [sum(w2[u][k] * a1[k] for k in range(h1)) + b2[u] for u in range(h2)]
                a2 = [v if v > 0.0 else 0.0 for v in z2]
                logit = sum(w3[u] * a2[u] for u in range(h2)) + b3
                prob = _sigmoid(logit)

                # Backward (binary cross-entropy wrt logit)
                d_logit = prob - float(yi)
                gb3 += d_logit
                da2 = [0.0] * h2
                for u in range(h2):
                    gw3[u] += d_logit * a2[u]
                    da2[u] = d_logit * w3[u]

                dz2 = [da2[u] if z2[u] > 0.0 else 0.0 for u in range(h2)]
                da1 = [0.0] * h1
                for u in range(h2):
                    gb2[u] += dz2[u]
                    for k in range(h1):
                        gw2[u][k] += dz2[u] * a1[k]
                        da1[k] += dz2[u] * w2[u][k]

                dz1 = [da1[k] if z1[k] > 0.0 else 0.0 for k in range(h1)]
                for k in range(h1):
                    gb1[k] += dz1[k]
                    for j in range(d_in):
                        gw1[k][j] += dz1[k] * xi[j]

            bc1 = 1.0 - beta1**step
            bc2 = 1.0 - beta2**step

            def adam_update(param: float, grad: float, m: float, v: float) -> tuple[float, float, float]:
                m_new = beta1 * m + (1.0 - beta1) * grad
                v_new = beta2 * v + (1.0 - beta2) * (grad * grad)
                m_hat = m_new / bc1
                v_hat = v_new / bc2
                return param - lr * m_hat / (math.sqrt(v_hat) + eps), m_new, v_new

            for k in range(h1):
                b1[k], m_b1[k], v_b1[k] = adam_update(b1[k], gb1[k] / n, m_b1[k], v_b1[k])
                for j in range(d_in):
                    g = gw1[k][j] / n + l2 * w1[k][j]
                    w1[k][j], m_w1[k][j], v_w1[k][j] = adam_update(w1[k][j], g, m_w1[k][j], v_w1[k][j])

            for u in range(h2):
                b2[u], m_b2[u], v_b2[u] = adam_update(b2[u], gb2[u] / n, m_b2[u], v_b2[u])
                for k in range(h1):
                    g = gw2[u][k] / n + l2 * w2[u][k]
                    w2[u][k], m_w2[u][k], v_w2[u][k] = adam_update(w2[u][k], g, m_w2[u][k], v_w2[u][k])

            for u in range(h2):
                g = gw3[u] / n + l2 * w3[u]
                w3[u], m_w3[u], v_w3[u] = adam_update(w3[u], g, m_w3[u], v_w3[u])
            b3, m_b3, v_b3 = adam_update(b3, gb3 / n, m_b3, v_b3)

            # Development validation early-stopping check (NEVER touches test split)
            if x_val and step % 10 == 0:
                val_loss = 0.0
                for xi, yi in zip(x_val, y_val):
                    a1 = [max(0.0, sum(w1[k][j] * xi[j] for j in range(d_in)) + b1[k]) for k in range(h1)]
                    a2 = [max(0.0, sum(w2[u][k] * a1[k] for k in range(h1)) + b2[u]) for u in range(h2)]
                    p = _clamp_prob(_sigmoid(sum(w3[u] * a2[u] for u in range(h2)) + b3))
                    val_loss += -(yi * math.log(p) + (1 - yi) * math.log(1.0 - p))
                val_loss /= len(x_val)
                if val_loss < best_val_loss:
                    best_val_loss = val_loss
                    best_params = (
                        [row[:] for row in w1],
                        b1[:],
                        [row[:] for row in w2],
                        b2[:],
                        w3[:],
                        b3,
                    )

        if best_params is not None:
            w1, b1, w2, b2, w3, b3 = best_params

        model = cls(w1, b1, w2, b2, w3, b3, PlattCalibrator(), seed=seed, hidden_widths=hidden_widths)
        val_logits = [model.forward_with_trace(xi)["logit"] for xi in x_val]
        model.calibrator = PlattCalibrator.fit(val_logits, y_val)
        return model

    def forward_with_trace(self, x: Sequence[float]) -> dict[str, Any]:
        h1, h2 = self.hidden_widths
        d_in = len(x)
        a1 = [round(max(0.0, sum(self.w1[k][j] * x[j] for j in range(d_in)) + self.b1[k]), 6) for k in range(h1)]
        a2 = [round(max(0.0, sum(self.w2[u][k] * a1[k] for k in range(h1)) + self.b2[u]), 6) for u in range(h2)]
        logit = sum(self.w3[u] * a2[u] for u in range(h2)) + self.b3
        prob = self.calibrator.predict_proba(logit)
        return {
            "hidden_layer_1_activations": a1,
            "hidden_layer_2_activations": a2,
            "logit": round(logit, 6),
            "calibrated_probability": round(prob, 6),
            "disclaimer": "Hidden activations are not explanations and are not nutrient measurements.",
        }

    def predict_proba(self, x: Sequence[float]) -> float:
        return self.forward_with_trace(x)["calibrated_probability"]

    def artifact_dict(self, preprocessor: FeaturePreprocessor) -> dict[str, Any]:
        core = {
            "model_family": "tabular_mlp_nutrition_risk",
            "schema_version": preprocessor.schema_version,
            "label_schema_version": LABEL_SCHEMA_VERSION,
            "preprocessing_sha256": preprocessor.preprocessing_sha256,
            "seed": self.seed,
            "architecture": {
                "input_dim": len(preprocessor.feature_order),
                "hidden_layers": [
                    {"name": "hidden_1", "width": self.hidden_widths[0], "activation": "ReLU"},
                    {"name": "hidden_2", "width": self.hidden_widths[1], "activation": "ReLU"},
                ],
                "output_dim": 1,
                "output_activation": "logit_platt_calibrated",
                "starter_widths_note": "Dense(32)->ReLU->Dense(16)->ReLU are starter widths, not proven optima.",
            },
            "calibration": self.calibrator.to_dict(),
            "weights_digest": _canonical_sha256(
                {
                    "w1": [[round(v, 5) for v in row] for row in self.w1],
                    "b1": [round(v, 5) for v in self.b1],
                    "w2": [[round(v, 5) for v in row] for row in self.w2],
                    "b2": [round(v, 5) for v in self.b2],
                    "w3": [round(v, 5) for v in self.w3],
                    "b3": round(self.b3, 5),
                }
            ),
        }
        core["model_artifact_sha256"] = _canonical_sha256(core)
        return core


def score_single_case(
    raw_predictors: dict[str, Any],
    *,
    preprocessor: Optional[FeaturePreprocessor],
    model: Optional[TabularMLPModel | LogisticRegressionModel],
    include_verified_trace: bool = False,
) -> dict[str, Any]:
    """
    Scores ONE decision-time observation safely.
    - Returns explicit unavailable state when artifact is missing.
    - Returns 'insufficient_evidence' or 'out_of_supported_scope' (probability: None) when abstaining.
    - Rejects forbidden leaked predictors or incompatible measurement methods.
    """
    if preprocessor is None or model is None:
        return {
            "status": "artifact_unavailable",
            "probability": None,
            "reason": "No verified model artifact is loaded; no risk score can be produced.",
            "trace": None,
        }

    ok_pred, pred_err, clean = validate_decision_time_predictors(raw_predictors)
    if not ok_pred:
        return {
            "status": "rejected_invalid_input",
            "probability": None,
            "reason": pred_err,
            "trace": None,
        }

    scope_status, scope_msg = check_inference_scope(clean)
    if scope_status != "supported":
        return {
            "status": scope_status,
            "probability": None,
            "reason": scope_msg,
            "trace": None,
        }

    vec = preprocessor.transform_one(clean)
    if isinstance(model, TabularMLPModel):
        trace = model.forward_with_trace(vec)
        return {
            "status": "scored",
            "probability": trace["calibrated_probability"],
            "logit": trace["logit"],
            "calibration": model.calibrator.to_dict(),
            "trace": trace if include_verified_trace else None,
            "limitations": [
                "Risk estimate for cases like those in the training dataset only; does not establish causation.",
                "Does not tell a caregiver whether to feed, diagnose a deficiency, or output a fertilizer dose.",
            ],
        }

    logit = model.forward_logit(vec)
    prob = round(model.calibrator.predict_proba(logit), 6)
    return {
        "status": "scored",
        "probability": prob,
        "logit": round(logit, 6),
        "calibration": model.calibrator.to_dict(),
        "trace": None,
        "limitations": [
            "Risk estimate for cases like those in the training dataset only; does not establish causation.",
            "Does not tell a caregiver whether to feed, diagnose a deficiency, or output a fertilizer dose.",
        ],
    }


def compute_binary_evaluation_metrics(
    probs: Sequence[Optional[float]],
    labels: Sequence[int],
    *,
    threshold: float = 0.5,
) -> dict[str, Any]:
    """
    Computes held-out support, coverage after abstention, false reassurance on adverse cases,
    sensitivity, precision, Brier score, and ECE calibration separately.
    """
    total = len(labels)
    scored_pairs = [(p, y) for p, y in zip(probs, labels) if p is not None]
    covered = len(scored_pairs)
    coverage = round(covered / total, 4) if total > 0 else 0.0

    if covered == 0:
        return {
            "total_support": total,
            "scored_support": 0,
            "coverage_after_abstention": 0.0,
            "adverse_support": sum(labels),
            "false_reassurance_on_adverse": None,
            "sensitivity": None,
            "precision": None,
            "calibration": {"brier_score": None, "ece": None},
        }

    tp = fp = tn = fn = 0
    brier_sum = 0.0
    for p, y in scored_pairs:
        pred = 1 if p >= threshold else 0
        if y == 1 and pred == 1:
            tp += 1
        elif y == 0 and pred == 1:
            fp += 1
        elif y == 0 and pred == 0:
            tn += 1
        else:
            fn += 1
        brier_sum += (p - float(y)) ** 2

    adverse_scored = tp + fn
    sensitivity = round(tp / adverse_scored, 4) if adverse_scored > 0 else None
    false_reassurance = round(fn / adverse_scored, 4) if adverse_scored > 0 else None
    precision = round(tp / (tp + fp), 4) if (tp + fp) > 0 else None
    brier = round(brier_sum / covered, 4)

    # 5-bin Expected Calibration Error (ECE)
    bins: list[list[tuple[float, int]]] = [[] for _ in range(5)]
    for p, y in scored_pairs:
        idx = min(4, int(p * 5))
        bins[idx].append((p, y))
    ece = 0.0
    for b in bins:
        if not b:
            continue
        avg_p = sum(p for p, _ in b) / len(b)
        avg_y = sum(y for _, y in b) / len(b)
        ece += (len(b) / covered) * abs(avg_p - avg_y)

    return {
        "total_support": total,
        "scored_support": covered,
        "coverage_after_abstention": coverage,
        "adverse_support": adverse_scored,
        "false_reassurance_on_adverse": false_reassurance,
        "sensitivity": sensitivity,
        "precision": precision,
        "calibration": {
            "brier_score": brier,
            "ece": round(ece, 4),
        },
    }


def evaluate_nutrition_risk_pipeline(
    records: Sequence[dict[str, Any]],
    *,
    release_id: str,
    seed: int = 42,
    allow_synthetic_for_plumbing: bool = False,
) -> dict[str, Any]:
    """
    Full reproducible Nutrition Risk training & locked-holdout evaluation pipeline.
    - Rejects synthetic records unless explicitly invoked for isolated plumbing tests.
    - Refuses measured comparison claims when independent group support is insufficient.
    - Recommends 'keep_baseline' if the MLP adds no measured safety/calibration value.
    """
    eligible_records: list[dict[str, Any]] = []
    rejected_reasons: dict[str, int] = {}

    for rec in records:
        ok, reason, label = validate_record_eligibility(
            rec, allow_synthetic_for_plumbing=allow_synthetic_for_plumbing
        )
        if not ok or label is None:
            key = reason or "UNKNOWN_REJECTION"
            rejected_reasons[key] = rejected_reasons.get(key, 0) + 1
            continue
        _, _, clean_pred = validate_decision_time_predictors(rec["predictors"])
        eligible_records.append(
            {
                "case_id": rec["case_id"],
                "household_id": rec["household_id"],
                "plant_instance_id": rec["plant_instance_id"],
                "reviewer_verdict": rec["reviewer_verdict"],
                "label": label,
                "clean_predictors": clean_pred,
                "deterministic_rule_flagged": bool(rec.get("deterministic_rule_flagged", False)),
            }
        )

    if len(eligible_records) == 0:
        return {
            "status": "waiting_for_data",
            "release_id": release_id,
            "plumbing_only": allow_synthetic_for_plumbing,
            "eligible_count": 0,
            "rejected_reasons": rejected_reasons,
            "comparison_verdict": "not_enough_evidence",
            "note": "Awaiting reviewed outcomes — zero eligible reviewed post-feeding follow-up records available.",
        }

    splits = build_grouped_splits(eligible_records, seed=seed)
    overlap_errors = verify_no_group_overlap(splits)
    if overlap_errors:
        return {
            "status": "blocked",
            "release_id": release_id,
            "errors": overlap_errors,
            "comparison_verdict": "not_enough_evidence",
        }

    if not splits["train"] or not splits["val"] or not splits["test"]:
        return {
            "status": "waiting_for_data",
            "release_id": release_id,
            "eligible_count": len(eligible_records),
            "split_counts": {k: len(v) for k, v in splits.items()},
            "comparison_verdict": "not_enough_evidence",
            "note": "Insufficient independent groups to form train, val, and locked test splits.",
        }

    # Fit preprocessing strictly on train rows
    preprocessor = FeaturePreprocessor.fit_on_train([r["clean_predictors"] for r in splits["train"]])
    x_train = [preprocessor.transform_one(r["clean_predictors"]) for r in splits["train"]]
    y_train = [r["label"] for r in splits["train"]]
    x_val = [preprocessor.transform_one(r["clean_predictors"]) for r in splits["val"]]
    y_val = [r["label"] for r in splits["val"]]
    x_test = [preprocessor.transform_one(r["clean_predictors"]) for r in splits["test"]]
    y_test = [r["label"] for r in splits["test"]]

    locked_test_manifest_sha256 = _canonical_sha256(
        sorted([r["case_id"] for r in splits["test"]])
    )

    base_rate = BaseRateModel.fit(y_train)
    logreg = LogisticRegressionModel.fit(x_train, y_train, x_val, y_val, seed=seed)
    mlp = TabularMLPModel.fit(x_train, y_train, x_val, y_val, seed=seed)

    test_households = {r["household_id"] for r in splits["test"]}
    test_adverse_households = {r["household_id"] for r in splits["test"] if r["label"] == 1}

    base_metrics = compute_binary_evaluation_metrics(
        [base_rate.predict_proba(x) for x in x_test], y_test
    )
    logreg_metrics = compute_binary_evaluation_metrics(
        [logreg.predict_proba(x) for x in x_test], y_test
    )
    mlp_metrics = compute_binary_evaluation_metrics(
        [mlp.predict_proba(x) for x in x_test], y_test
    )

    # Separate non-probabilistic scorecard for deterministic rules flags
    rules_flagged_adverse = sum(
        1 for r in splits["test"] if r["deterministic_rule_flagged"] and r["label"] == 1
    )
    rules_flagged_benign = sum(
        1 for r in splits["test"] if r["deterministic_rule_flagged"] and r["label"] == 0
    )
    rules_scorecard = {
        "note": "Deterministic rules do not emit probabilities; reported as separate review-flag counts only.",
        "flagged_adverse_count": rules_flagged_adverse,
        "flagged_non_adverse_count": rules_flagged_benign,
        "total_adverse_in_holdout": sum(y_test),
    }

    enough_groups = (
        len(test_households) >= MIN_HOLDOUT_GROUPS
        and len(test_adverse_households) >= MIN_HOLDOUT_ADVERSE_GROUPS
    )

    if not enough_groups:
        verdict = "not_enough_evidence"
        verdict_reason = (
            f"Not enough evidence: locked holdout has {len(test_households)} independent household groups "
            f"({len(test_adverse_households)} adverse); minimum required is {MIN_HOLDOUT_GROUPS} groups "
            f"and {MIN_HOLDOUT_ADVERSE_GROUPS} adverse groups."
        )
    else:
        lr_brier = logreg_metrics["calibration"]["brier_score"]
        mlp_brier = mlp_metrics["calibration"]["brier_score"]
        lr_fnr = logreg_metrics["false_reassurance_on_adverse"]
        mlp_fnr = mlp_metrics["false_reassurance_on_adverse"]
        if (
            mlp_brier is not None
            and lr_brier is not None
            and mlp_fnr is not None
            and lr_fnr is not None
            and mlp_brier < lr_brier - 0.005
            and mlp_fnr <= lr_fnr
        ):
            verdict = "candidate_better_pending_review"
            verdict_reason = (
                "MLP improved held-out Brier calibration without increasing false reassurance on adverse cases; "
                "requires independent human reviewer decision."
            )
        else:
            verdict = "keep_baseline"
            verdict_reason = (
                "Keep baseline: MLP did not show a clear safety and calibration gain over logistic regression "
                "on the locked holdout."
            )

    mlp_artifact = mlp.artifact_dict(preprocessor)
    logreg_artifact = logreg.artifact_dict(preprocessor)

    report_core = {
        "release_id": release_id,
        "locked_test_manifest_sha256": locked_test_manifest_sha256,
        "feature_schema_version": FEATURE_SCHEMA_VERSION,
        "label_schema_version": LABEL_SCHEMA_VERSION,
        "preprocessing_sha256": preprocessor.preprocessing_sha256,
        "mlp_artifact_sha256": mlp_artifact["model_artifact_sha256"],
        "baseline_artifact_sha256": logreg_artifact["model_artifact_sha256"],
        "comparison_verdict": verdict,
    }
    evaluation_report_id = f"evalrep-{_canonical_sha256(report_core)[:12]}"

    return {
        "status": "evaluated",
        "plumbing_only": allow_synthetic_for_plumbing,
        "release_id": release_id,
        "evaluation_report_id": evaluation_report_id,
        "locked_test_manifest_sha256": locked_test_manifest_sha256,
        "feature_schema_version": FEATURE_SCHEMA_VERSION,
        "label_schema_version": LABEL_SCHEMA_VERSION,
        "preprocessing": preprocessor.to_dict(),
        "split_counts": {k: len(v) for k, v in splits.items()},
        "holdout_independent_groups": len(test_households),
        "holdout_adverse_groups": len(test_adverse_households),
        "rejected_reasons": rejected_reasons,
        "artifacts": {
            "baseline_logreg": logreg_artifact,
            "candidate_mlp": mlp_artifact,
        },
        "holdout_metrics": {
            "base_rate_reference": base_metrics,
            "baseline_logreg": logreg_metrics,
            "candidate_mlp": mlp_metrics,
        },
        "deterministic_rules_scorecard": rules_scorecard,
        "comparison_verdict": verdict,
        "comparison_reason": verdict_reason,
    }


def generate_synthetic_plumbing_fixtures(
    *,
    num_households: int = 36,
    seed: int = 101,
) -> list[dict[str, Any]]:
    """
    Isolated synthetic fixtures strictly for Python pipeline plumbing tests.
    Tagged data_origin='synthetic' so real research releases hard-block them.
    """
    rng = random.Random(seed)
    records: list[dict[str, Any]] = []
    for i in range(num_households):
        hh_id = f"syn-hh-{i:03d}"
        pl_id = f"syn-pl-{i:03d}"
        species = "golden-pothos" if i % 2 == 0 else "snake-plant"
        is_risky = (i % 3 == 0)
        drainage = "no_drainage" if (is_risky and i % 6 == 0) else "open_drainage"
        moisture = "repeatedly_wet" if is_risky else "normal_drydown"
        salt_crust = "yes" if (is_risky and i % 2 == 0) else "no"
        tip_burn = "yes" if (is_risky and i % 4 == 0) else "no"
        starter = "yes" if (is_risky and i % 5 == 0) else "no"
        growth = "steady_no_new_growth" if is_risky else "active_new_growth"
        light = "low_dim" if (is_risky and i % 3 == 0) else "bright_indirect"
        ec_delta = round(1.8 + rng.uniform(-0.3, 0.4), 2) if is_risky else round(0.2 + rng.uniform(-0.1, 0.2), 2)
        verdict = "adverse" if (is_risky and rng.random() < 0.85) or (not is_risky and rng.random() < 0.08) else "no_adverse"

        records.append(
            {
                "case_id": f"syn-case-{i:03d}",
                "household_id": hh_id,
                "plant_instance_id": pl_id,
                "data_origin": "synthetic",
                "action_taken": "fed",
                "unobserved": False,
                "followup_window_days": 21,
                "reviewer_verdict": verdict,
                "deterministic_rule_flagged": is_risky,
                "predictors": {
                    "species_group": species,
                    "species_confirmed": True,
                    "domain": "indoor",
                    "light_level": light,
                    "growth_stage": growth,
                    "moisture_trend": moisture,
                    "drainage_state": drainage,
                    "root_history": "uninspected",
                    "salt_crust_on_surface": salt_crust,
                    "leaf_tip_burn_baseline": tip_burn,
                    "substrate_age_category": "mature_mix",
                    "last_fed_state": "known" if is_risky else "never_fed",
                    "active_starter_or_controlled_release": starter,
                    "proposed_action": "fed",
                    "proposed_product_category": "liquid_indoor",
                    "pot_volume_l": 2.4 if species == "golden-pothos" else 1.6,
                    "pot_volume_unit": "L",
                    "lab_measurements": [
                        {"matrix": "inflow", "ec_ms_cm": 0.4, "unit": "mS/cm", "calibrated": True},
                        {"matrix": "runoff", "ec_ms_cm": round(0.4 + ec_delta, 2), "unit": "mS/cm", "calibrated": True},
                    ]
                    if i % 2 == 0
                    else [],
                },
            }
        )
    return records
