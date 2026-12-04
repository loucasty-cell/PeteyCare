"""
Executable unit & pipeline tests for PeteyCare Lab Nutrition Risk Research trainer.
Run with: python3 -m unittest discover -s ml_backend/tests -v
"""

from __future__ import annotations

import copy
import sys
import unittest
from pathlib import Path

ML_ROOT = Path(__file__).resolve().parents[1]
if str(ML_ROOT) not in sys.path:
    sys.path.insert(0, str(ML_ROOT))

from app.nutrition_risk_model import (  # noqa: E402
    FEATURE_SCHEMA_VERSION,
    LABEL_SCHEMA_VERSION,
    FeaturePreprocessor,
    TabularMLPModel,
    build_feature_order,
    build_grouped_splits,
    evaluate_nutrition_risk_pipeline,
    extract_compatible_paired_ec_delta,
    generate_synthetic_plumbing_fixtures,
    score_single_case,
    validate_decision_time_predictors,
    validate_record_eligibility,
    verify_no_group_overlap,
)


def _sample_predictors(**overrides):
    base = {
        "species_group": "golden-pothos",
        "species_confirmed": True,
        "domain": "indoor",
        "light_level": "bright_indirect",
        "growth_stage": "active_new_growth",
        "moisture_trend": "normal_drydown",
        "drainage_state": "open_drainage",
        "root_history": "healthy_observed",
        "salt_crust_on_surface": "no",
        "leaf_tip_burn_baseline": "no",
        "substrate_age_category": "mature_mix",
        "last_fed_state": "known",
        "active_starter_or_controlled_release": "no",
        "proposed_action": "fed",
        "proposed_product_category": "liquid_indoor",
        "pot_volume_l": 2.4,
        "pot_volume_unit": "L",
        "lab_measurements": [
            {"matrix": "inflow", "ec_ms_cm": 0.4, "unit": "mS/cm", "calibrated": True},
            {"matrix": "runoff", "ec_ms_cm": 0.85, "unit": "mS/cm", "calibrated": True},
        ],
    }
    base.update(overrides)
    return base


class TestNutritionRiskModel(unittest.TestCase):
    def test_feature_order_and_unknown_missingness_indicators(self):
        order = build_feature_order()
        self.assertIn("num:pot_volume_l_z", order)
        self.assertIn("miss:pot_volume_l_is_missing", order)
        self.assertIn("num:paired_ec_delta_ms_cm_z", order)
        self.assertIn("miss:paired_ec_delta_ms_cm_is_missing", order)
        self.assertIn("cat:light_level=unknown", order)

        # Missing/unknown values must map to explicit =unknown and is_missing=1.0, never unflagged 0/-1
        clean_train = [
            validate_decision_time_predictors(_sample_predictors())[2],
            validate_decision_time_predictors(
                _sample_predictors(
                    pot_volume_l=3.6,
                    lab_measurements=[
                        {"matrix": "inflow", "ec_ms_cm": 0.3, "unit": "mS/cm", "calibrated": True},
                        {"matrix": "runoff", "ec_ms_cm": 1.5, "unit": "mS/cm", "calibrated": True},
                    ],
                )
            )[2],
        ]
        prep = FeaturePreprocessor.fit_on_train(clean_train)

        unknown_pred = validate_decision_time_predictors(
            _sample_predictors(
                light_level=None,
                pot_volume_l=None,
                lab_measurements=None,
            )
        )[2]
        vec = prep.transform_one(unknown_pred)
        idx = {name: i for i, name in enumerate(prep.feature_order)}

        self.assertEqual(vec[idx["cat:light_level=unknown"]], 1.0)
        self.assertEqual(vec[idx["miss:pot_volume_l_is_missing"]], 1.0)
        self.assertEqual(vec[idx["miss:paired_ec_delta_ms_cm_is_missing"]], 1.0)

    def test_rejects_leakage_post_feed_id_and_simulator_fields(self):
        forbidden_cases = [
            {"followup_tip_burn": "yes"},
            {"post_feed_ec": 2.3},
            {"household_id": "hh-leak"},
            {"plant_instance_id": "pl-leak"},
            {"case_id": "case-leak"},
            {"simulated_uptake_pct": 82.0},
            {"nutrition_policy_action": "hold_feed"},
            {"reviewer_verdict": "adverse"},
        ]
        for extra in forbidden_cases:
            raw = _sample_predictors(**extra)
            ok, reason, _ = validate_decision_time_predictors(raw)
            self.assertFalse(ok, f"Expected rejection for leaked field {extra}")
            self.assertIsNotNone(reason)

    def test_different_outcomes_do_not_alter_input_vector(self):
        fixtures = generate_synthetic_plumbing_fixtures(num_households=12, seed=7)
        train_clean = [validate_decision_time_predictors(r["predictors"])[2] for r in fixtures]
        prep = FeaturePreprocessor.fit_on_train(train_clean)

        rec_a = copy.deepcopy(fixtures[0])
        rec_b = copy.deepcopy(fixtures[0])
        rec_a["reviewer_verdict"] = "adverse"
        rec_b["reviewer_verdict"] = "no_adverse"

        vec_a = prep.transform_one(validate_decision_time_predictors(rec_a["predictors"])[2])
        vec_b = prep.transform_one(validate_decision_time_predictors(rec_b["predictors"])[2])
        self.assertEqual(vec_a, vec_b)

    def test_rejects_incompatible_units_matrices_and_uncalibrated_probes(self):
        # Incompatible EC matrix (inflow paired with substrate_extract)
        ec_val, ec_err = extract_compatible_paired_ec_delta(
            [
                {"matrix": "inflow", "ec_ms_cm": 0.4, "unit": "mS/cm", "calibrated": True},
                {"matrix": "substrate_extract", "ec_ms_cm": 1.6, "unit": "mS/cm", "calibrated": True},
            ]
        )
        self.assertIsNone(ec_val)
        self.assertEqual(ec_err, "INCOMPATIBLE_MEASUREMENT_MATRICES")

        # Uncalibrated EC probe
        ec_val2, ec_err2 = extract_compatible_paired_ec_delta(
            [
                {"matrix": "inflow", "ec_ms_cm": 0.4, "unit": "mS/cm", "calibrated": False},
                {"matrix": "runoff", "ec_ms_cm": 0.9, "unit": "mS/cm", "calibrated": True},
            ]
        )
        self.assertIsNone(ec_val2)
        self.assertEqual(ec_err2, "UNCALIBRATED_MEASUREMENT")

        # Wrong EC unit (ppm instead of mS/cm)
        ec_val3, ec_err3 = extract_compatible_paired_ec_delta(
            [
                {"matrix": "inflow", "ec_ms_cm": 400, "unit": "ppm", "calibrated": True},
                {"matrix": "runoff", "ec_ms_cm": 900, "unit": "ppm", "calibrated": True},
            ]
        )
        self.assertIsNone(ec_val3)
        self.assertEqual(ec_err3, "INCOMPATIBLE_UNIT:ppm")

        # Wrong pot volume unit (gal instead of L)
        ok_vol, reason_vol, _ = validate_decision_time_predictors(
            _sample_predictors(pot_volume_unit="gal")
        )
        self.assertFalse(ok_vol)
        self.assertIn("POT_VOLUME_UNIT", reason_vol or "")

    def test_unavailable_artifact_returns_no_probability(self):
        out = score_single_case(
            _sample_predictors(),
            preprocessor=None,
            model=None,
        )
        self.assertEqual(out["status"], "artifact_unavailable")
        self.assertIsNone(out["probability"])

    def test_grouped_splits_have_zero_household_or_plant_overlap(self):
        fixtures = generate_synthetic_plumbing_fixtures(num_households=30, seed=19)
        extra = copy.deepcopy(fixtures[0])
        extra["case_id"] = "syn-case-dup-hh"
        extra["plant_instance_id"] = "syn-pl-shared-hh"
        fixtures.append(extra)

        eligible = []
        for r in fixtures:
            ok, _, label = validate_record_eligibility(r, allow_synthetic_for_plumbing=True)
            if ok and label is not None:
                eligible.append({**r, "label": label})

        splits = build_grouped_splits(eligible, seed=42)
        overlaps = verify_no_group_overlap(splits)
        self.assertEqual(overlaps, [])

        hh0_splits = {
            split_name
            for split_name, rows in splits.items()
            for row in rows
            if row["household_id"] == fixtures[0]["household_id"]
        }
        self.assertEqual(len(hh0_splits), 1)

    def test_preprocessing_fits_strictly_on_train_only(self):
        fixtures = generate_synthetic_plumbing_fixtures(num_households=30, seed=23)
        splits = build_grouped_splits(
            [{**r, "label": 1 if r["reviewer_verdict"] == "adverse" else 0} for r in fixtures],
            seed=42,
        )
        train_preds = [validate_decision_time_predictors(r["predictors"])[2] for r in splits["train"]]
        prep_1 = FeaturePreprocessor.fit_on_train(train_preds)

        # Mutate test split dramatically — must NOT change train-fitted means/stds or SHA-256
        mutated_splits = copy.deepcopy(splits)
        for row in mutated_splits["test"]:
            row["predictors"]["pot_volume_l"] = 99.0

        train_preds_2 = [
            validate_decision_time_predictors(r["predictors"])[2] for r in mutated_splits["train"]
        ]
        prep_2 = FeaturePreprocessor.fit_on_train(train_preds_2)

        self.assertEqual(prep_1.numeric_means, prep_2.numeric_means)
        self.assertEqual(prep_1.numeric_stds, prep_2.numeric_stds)
        self.assertEqual(prep_1.preprocessing_sha256, prep_2.preprocessing_sha256)

    def test_synthetic_fixtures_hard_blocked_for_real_release(self):
        fixtures = generate_synthetic_plumbing_fixtures(num_households=36, seed=101)
        result = evaluate_nutrition_risk_pipeline(
            fixtures,
            release_id="real-release-test",
            seed=42,
            allow_synthetic_for_plumbing=False,
        )
        self.assertEqual(result["status"], "waiting_for_data")
        self.assertEqual(result["eligible_count"], 0)
        self.assertIn("SYNTHETIC_BLOCKED_FROM_RESEARCH", result["rejected_reasons"])

    def test_locked_test_evaluation_is_reproducible_and_validates_support(self):
        fixtures = generate_synthetic_plumbing_fixtures(num_households=40, seed=101)
        rep1 = evaluate_nutrition_risk_pipeline(
            fixtures,
            release_id="plumbing-rel-v1",
            seed=42,
            allow_synthetic_for_plumbing=True,
        )
        rep2 = evaluate_nutrition_risk_pipeline(
            fixtures,
            release_id="plumbing-rel-v1",
            seed=42,
            allow_synthetic_for_plumbing=True,
        )
        self.assertEqual(rep1["status"], "evaluated")
        self.assertEqual(rep1["feature_schema_version"], FEATURE_SCHEMA_VERSION)
        self.assertEqual(rep1["label_schema_version"], LABEL_SCHEMA_VERSION)
        self.assertEqual(rep1["evaluation_report_id"], rep2["evaluation_report_id"])
        self.assertEqual(rep1["locked_test_manifest_sha256"], rep2["locked_test_manifest_sha256"])
        self.assertEqual(
            rep1["artifacts"]["candidate_mlp"]["model_artifact_sha256"],
            rep2["artifacts"]["candidate_mlp"]["model_artifact_sha256"],
        )
        self.assertEqual(rep1["holdout_metrics"], rep2["holdout_metrics"])
        self.assertIn("deterministic_rules_scorecard", rep1)

    def test_insufficient_holdout_groups_returns_not_enough_evidence(self):
        small = generate_synthetic_plumbing_fixtures(num_households=10, seed=11)
        res = evaluate_nutrition_risk_pipeline(
            small,
            release_id="plumbing-small-v1",
            seed=42,
            allow_synthetic_for_plumbing=True,
        )
        self.assertEqual(res["comparison_verdict"], "not_enough_evidence")

    def test_abstention_for_out_of_scope_and_missing_core_context(self):
        fixtures = generate_synthetic_plumbing_fixtures(num_households=24, seed=55)
        train_clean = [validate_decision_time_predictors(r["predictors"])[2] for r in fixtures]
        prep = FeaturePreprocessor.fit_on_train(train_clean)
        x_all = [prep.transform_one(c) for c in train_clean]
        y_all = [1 if r["reviewer_verdict"] == "adverse" else 0 for r in fixtures]
        mlp = TabularMLPModel.fit(x_all[:18], y_all[:18], x_all[18:], y_all[18:], seed=42)

        # Out of supported scope (outdoor domain)
        outdoor = score_single_case(
            _sample_predictors(domain="outdoor"),
            preprocessor=prep,
            model=mlp,
        )
        self.assertEqual(outdoor["status"], "out_of_supported_scope")
        self.assertIsNone(outdoor["probability"])

        # Insufficient evidence (missing multiple core context fields)
        sparse = score_single_case(
            _sample_predictors(
                light_level="unknown",
                growth_stage="unknown",
                moisture_trend="unknown",
                drainage_state="unknown",
            ),
            preprocessor=prep,
            model=mlp,
        )
        self.assertEqual(sparse["status"], "insufficient_evidence")
        self.assertIsNone(sparse["probability"])

        # Supported case with optional verified trace includes mandatory non-explanation label
        supported = score_single_case(
            _sample_predictors(),
            preprocessor=prep,
            model=mlp,
            include_verified_trace=True,
        )
        self.assertEqual(supported["status"], "scored")
        self.assertIsNotNone(supported["probability"])
        self.assertIsNotNone(supported["trace"])
        self.assertIn("not explanations", str(supported["trace"]).lower())


if __name__ == "__main__":
    unittest.main()
