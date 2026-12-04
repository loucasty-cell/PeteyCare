import test from 'node:test';
import assert from 'node:assert/strict';
import {
  auditLabRootZoneMeasurements,
  evaluateNutritionCheckup,
  exportNutritionReviewCase,
  NUTRITION_DEMO_FIXTURES,
  NUTRITION_EVIDENCE_REGISTRY,
  NUTRITION_POLICY_VERSION,
  replayNutritionCases,
  validateFeedPerLabelGate,
  type NutritionCheckupSnapshot,
} from '../src/engine/nutritionPolicy.ts';

const EVAL_ISO = '2026-06-15T12:00:00.000Z';

function makeClearSnapshot(overrides?: {
  supply?: Partial<NutritionCheckupSnapshot['supply']>;
  access?: Partial<NutritionCheckupSnapshot['access']>;
  demand?: Partial<NutritionCheckupSnapshot['demand']>;
  dataOrigin?: NutritionCheckupSnapshot['dataOrigin'];
}): NutritionCheckupSnapshot {
  return {
    specimenId: 'spec-pothos-1',
    dataOrigin: overrides?.dataOrigin ?? 'observed',
    observedAtIso: '2026-06-15T11:30:00.000Z',
    supply: {
      lastFedState: 'never_fed',
      lastFedAtIso: null,
      fertilizerType: 'none',
      activeStarterOrControlledRelease: 'no',
      repottedRecently: 'no',
      repottedAtIso: null,
      productLabel: {
        verifiedIndoorAppropriate: true,
        labelRef: 'Balanced Indoor Liquid Label (every 28 days)',
        recommendedIntervalDays: 28,
      },
      ...overrides?.supply,
    },
    access: {
      drainageState: 'open_drainage',
      moistureTrend: 'normal_drydown',
      rootHistory: 'uninspected',
      saltCrustOnSurface: 'no',
      leafTipBurn: 'no',
      lightLevel: 'bright_indirect',
      substrateAgeCategory: 'mature_mix',
      potVolumeL: 2.5,
      rootDepthCm: null,
      labMeasurements: [],
      ...overrides?.access,
    },
    demand: {
      speciesId: 'golden-pothos',
      speciesConfirmed: true,
      growthStage: 'active_new_growth',
      foliarSymptoms: ['none'],
      photoOnlyYellowing: false,
      ...overrides?.demand,
    },
  };
}

test('Evidence registry includes all 5 required general houseplant UMD/NCBI/WSU references', () => {
  assert.equal(NUTRITION_EVIDENCE_REGISTRY.length, 5);
  const urls = NUTRITION_EVIDENCE_REGISTRY.map((r) => r.url);
  assert.ok(urls.some((u) => u.includes('fertilizing-indoor-plants')));
  assert.ok(urls.some((u) => u.includes('fertilizer-toxicity-houseplants')));
  assert.ok(urls.some((u) => u.includes('mineral-deposits-pots-and-soil')));
  assert.ok(urls.some((u) => u.includes('PMC7140967')));
  assert.ok(urls.some((u) => u.includes('coffee-grounds')));
  assert.ok(NUTRITION_EVIDENCE_REGISTRY.every((r) => r.evidenceScope === 'general_houseplant_guidance'));
});

test('All isolated demo fixtures evaluate deterministically to their expected action', () => {
  for (const fixture of NUTRITION_DEMO_FIXTURES) {
    const decision = evaluateNutritionCheckup(fixture.snapshot, fixture.evaluatedAtIso);
    assert.equal(decision.action, fixture.expectedAction, `Fixture ${fixture.id} mismatch`);
    assert.equal(decision.dataOrigin, 'synthetic');
  }
});

test('Precedence 1: wet soil or no drainage overrides vigorous growth, yellowing, and verified label; never prescribes flushing an undrained pot', () => {
  const wetYellow = makeClearSnapshot({
    access: { moistureTrend: 'repeatedly_wet' },
    demand: { growthStage: 'active_new_growth', foliarSymptoms: ['yellowing_lower'] },
  });
  const dWet = evaluateNutritionCheckup(wetYellow, EVAL_ISO);
  assert.equal(dWet.action, 'FIX_CONDITIONS_FIRST');
  assert.equal(dWet.positiveGatePassed, false);

  const noDrain = makeClearSnapshot({
    access: { drainageState: 'no_drainage', saltCrustOnSurface: 'yes', leafTipBurn: 'yes' },
  });
  const dNoDrain = evaluateNutritionCheckup(noDrain, EVAL_ISO);
  assert.equal(dNoDrain.action, 'FIX_CONDITIONS_FIRST');
  assert.match(dNoDrain.nextStep, /do not flush/i);
});

test('Salt buildup requires corroboration; isolated white crust alone is not treated as proven toxicity, and unknown drainage blocks flushing', () => {
  // Corroborated salt buildup with open drainage -> CHECK_SALTS
  const corroborated = makeClearSnapshot({
    access: { saltCrustOnSurface: 'yes', leafTipBurn: 'yes', drainageState: 'open_drainage' },
  });
  assert.equal(evaluateNutritionCheckup(corroborated, EVAL_ISO).action, 'CHECK_SALTS');

  // Corroborated salt buildup with unknown drainage -> HOLD_FEED (never prescribe flushing)
  const saltUnknownDrain = makeClearSnapshot({
    access: { saltCrustOnSurface: 'yes', leafTipBurn: 'yes', drainageState: 'unknown' },
  });
  const dHold = evaluateNutritionCheckup(saltUnknownDrain, EVAL_ISO);
  assert.equal(dHold.action, 'HOLD_FEED');
  assert.ok(dHold.reasonCodes.includes('DRAINAGE_UNVERIFIED_BLOCKS_FLUSH'));

  // Isolated crust alone with no active growth -> HOLD_FEED with mineral deposit note (not CHECK_SALTS)
  const isolatedCrust = makeClearSnapshot({
    access: { saltCrustOnSurface: 'yes', leafTipBurn: 'no' },
    demand: { growthStage: 'steady_no_new_growth' },
  });
  const dIso = evaluateNutritionCheckup(isolatedCrust, EVAL_ISO);
  assert.equal(dIso.action, 'HOLD_FEED');
  assert.ok(dIso.reasonCodes.includes('ISOLATED_SURFACE_CRUST_NOTE'));
});

test('Recent feed respects verified product interval (no hard-coded 30-day rule) and pre-fertilized mix holds feed', () => {
  // Fed 10 days ago with verified 14-day label -> HOLD_FEED
  const recentWithinLabel = makeClearSnapshot({
    supply: {
      lastFedState: 'known',
      lastFedAtIso: '2026-06-05T12:00:00.000Z',
      fertilizerType: 'liquid',
      productLabel: {
        verifiedIndoorAppropriate: true,
        labelRef: 'Indoor Liquid (14d)',
        recommendedIntervalDays: 14,
      },
    },
  });
  assert.equal(evaluateNutritionCheckup(recentWithinLabel, EVAL_ISO).action, 'HOLD_FEED');

  // Fed 20 days ago with verified 14-day label -> passes interval check (proves no hard-coded 30d rule!)
  const pastVerified14d = makeClearSnapshot({
    supply: {
      lastFedState: 'known',
      lastFedAtIso: '2026-05-26T12:00:00.000Z',
      fertilizerType: 'liquid',
      productLabel: {
        verifiedIndoorAppropriate: true,
        labelRef: 'Indoor Liquid (14d)',
        recommendedIntervalDays: 14,
      },
    },
  });
  assert.equal(evaluateNutritionCheckup(pastVerified14d, EVAL_ISO).action, 'FEED_PER_LABEL');

  // Known last feed date with NO verified interval -> CHECK_FEED_HISTORY (never invents 30d)
  const noInterval = makeClearSnapshot({
    supply: {
      lastFedState: 'known',
      lastFedAtIso: '2026-05-01T12:00:00.000Z',
      fertilizerType: 'liquid',
      productLabel: {
        verifiedIndoorAppropriate: true,
        labelRef: 'Indoor Liquid',
        recommendedIntervalDays: null,
      },
    },
  });
  assert.equal(evaluateNutritionCheckup(noInterval, EVAL_ISO).action, 'CHECK_FEED_HISTORY');

  // Pre-fertilized mix -> HOLD_FEED
  const preFert = makeClearSnapshot({
    supply: { activeStarterOrControlledRelease: 'yes', fertilizerType: 'pre_fertilized_mix' },
  });
  assert.equal(evaluateNutritionCheckup(preFert, EVAL_ISO).action, 'HOLD_FEED');
});

test('Photo-only yellowing, unknown drainage, unconfirmed species, and unverified label fail closed (never FEED_PER_LABEL)', () => {
  assert.equal(
    evaluateNutritionCheckup(
      makeClearSnapshot({ demand: { photoOnlyYellowing: true, foliarSymptoms: ['yellowing_general'] } }),
      EVAL_ISO
    ).action,
    'NEED_MORE_INFO'
  );

  assert.equal(
    evaluateNutritionCheckup(makeClearSnapshot({ access: { drainageState: 'unknown' } }), EVAL_ISO).action,
    'NEED_MORE_INFO'
  );

  assert.equal(
    evaluateNutritionCheckup(
      makeClearSnapshot({ demand: { speciesId: 'golden-pothos', speciesConfirmed: false } }),
      EVAL_ISO
    ).action,
    'NEED_MORE_INFO'
  );

  assert.equal(
    evaluateNutritionCheckup(
      makeClearSnapshot({
        supply: {
          productLabel: {
            verifiedIndoorAppropriate: false,
            labelRef: null,
            recommendedIntervalDays: null,
          },
        },
      }),
      EVAL_ISO
    ).action,
    'CHECK_FEED_HISTORY'
  );
});

test('Lab pH/EC audit rejects uncalibrated, stale, and cross-matrix comparisons; flags paired calibrated runoff jump', () => {
  const uncalibrated = auditLabRootZoneMeasurements(
    [
      { id: '1', matrix: 'inflow', ecMsCm: 0.4, ph: 7.0, calibrated: false, measuredAtIso: EVAL_ISO, provenance: 'measured' },
      { id: '2', matrix: 'runoff', ecMsCm: 3.5, ph: 6.5, calibrated: false, measuredAtIso: EVAL_ISO, provenance: 'measured' },
    ],
    EVAL_ISO
  );
  assert.equal(uncalibrated.usablePairedSalinitySignal, false);

  const stale = auditLabRootZoneMeasurements(
    [
      { id: '1', matrix: 'inflow', ecMsCm: 0.4, ph: 7.0, calibrated: true, measuredAtIso: '2026-05-01T00:00:00.000Z', provenance: 'measured' },
      { id: '2', matrix: 'runoff', ecMsCm: 3.2, ph: 6.5, calibrated: true, measuredAtIso: '2026-05-01T00:00:00.000Z', provenance: 'measured' },
    ],
    EVAL_ISO
  );
  assert.equal(stale.usablePairedSalinitySignal, false);

  const crossMatrix = auditLabRootZoneMeasurements(
    [
      { id: '1', matrix: 'inflow', ecMsCm: 0.4, ph: 7.0, calibrated: true, measuredAtIso: EVAL_ISO, provenance: 'measured' },
      { id: '2', matrix: 'substrate_extract', ecMsCm: 3.2, ph: 6.5, calibrated: true, measuredAtIso: EVAL_ISO, provenance: 'measured' },
    ],
    EVAL_ISO
  );
  assert.equal(crossMatrix.usablePairedSalinitySignal, false);
  assert.ok(crossMatrix.warnings.some((w) => /not directly comparable/i.test(w)));

  const pairedJump = makeClearSnapshot({
    access: {
      labMeasurements: [
        { id: 'in-1', matrix: 'inflow', ecMsCm: 0.4, ph: 7.0, calibrated: true, measuredAtIso: EVAL_ISO, provenance: 'measured' },
        { id: 'out-1', matrix: 'runoff', ecMsCm: 2.1, ph: 6.4, calibrated: true, measuredAtIso: EVAL_ISO, provenance: 'measured' },
      ],
    },
  });
  const dJump = evaluateNutritionCheckup(pairedJump, EVAL_ISO);
  assert.equal(dJump.action, 'CHECK_SALTS');
  assert.equal(dJump.labMeasurementAudit.usablePairedSalinitySignal, true);
});

test('Safety monotonicity invariant: worsening drainage or moisture can never promote a non-feed case to FEED_PER_LABEL', () => {
  const clear = makeClearSnapshot();
  assert.equal(evaluateNutritionCheckup(clear, EVAL_ISO).action, 'FEED_PER_LABEL');
  assert.equal(validateFeedPerLabelGate(clear, EVAL_ISO, auditLabRootZoneMeasurements([], EVAL_ISO)).passed, true);

  for (const worseDrain of ['unknown', 'no_drainage'] as const) {
    const worse = makeClearSnapshot({ access: { drainageState: worseDrain } });
    assert.notEqual(evaluateNutritionCheckup(worse, EVAL_ISO).action, 'FEED_PER_LABEL');
  }

  for (const worseMoisture of ['unknown', 'very_dry', 'repeatedly_wet', 'standing_water'] as const) {
    const worse = makeClearSnapshot({ access: { moistureTrend: worseMoisture } });
    assert.notEqual(evaluateNutritionCheckup(worse, EVAL_ISO).action, 'FEED_PER_LABEL');
  }
});

test('Export contract strips PII/notes, marks synthetic non-eligible, and deterministic replay is bit-for-bit stable', () => {
  const synth = NUTRITION_DEMO_FIXTURES[3];
  const decision = evaluateNutritionCheckup(synth.snapshot, synth.evaluatedAtIso);
  const exported = exportNutritionReviewCase({
    caseId: 'case-1',
    specimenId: synth.snapshot.specimenId,
    ownerGroupSeed: 'user@example.com',
    snapshot: { ...synth.snapshot, notes: 'Private home address 123 Main St' },
    decision,
  });

  assert.equal(exported.eligibleAsFieldEvidence, false);
  assert.equal(exported.dataOrigin, 'synthetic');
  assert.ok(exported.specimenGroupId.startsWith('spec_'));
  assert.ok(exported.householdGroupId.startsWith('hh_'));
  const serialized = JSON.stringify(exported);
  assert.ok(!serialized.includes('user@example.com'));
  assert.ok(!serialized.includes('123 Main St'));

  const replay = replayNutritionCases(
    [
      {
        caseId: 'case-1',
        snapshot: synth.snapshot,
        evaluatedAtIso: synth.evaluatedAtIso,
        previousPolicyVersion: NUTRITION_POLICY_VERSION,
        previousAction: decision.action,
      },
    ],
    NUTRITION_POLICY_VERSION
  );
  assert.equal(replay.totalCases, 1);
  assert.equal(replay.unchangedCount, 1);
  assert.equal(replay.changedCount, 0);
});
