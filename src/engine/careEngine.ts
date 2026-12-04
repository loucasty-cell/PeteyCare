import type {
  CareInput,
  CareResult,
  CareRuleDefinition,
  MissingFieldAdvice,
  ReviewFlag,
  RuleVersion,
  SpeciesChangeImpact,
  SpeciesProfile,
  UrgencyLevel,
} from '../types/lab.ts';

export const UNKNOWN_SPECIES_ID = 'unknown';
export const UNKNOWN_FALLBACK_THRESHOLD = 22;

/**
 * Canonical species registry ported directly from supplied engine_affb2871.js
 * with stable string IDs mapped to legacy numeric indices 0..7,
 * plus an explicit conservative fallback fixture for unknown/unresolved species.
 */
export const SPECIES_REGISTRY: SpeciesProfile[] = [
  {
    id: 'monstera',
    legacyIndex: 0,
    commonName: 'Monstera',
    latinName: 'Monstera deliciosa',
    dryThreshold: 26,
    leafShape: 'split',
    lightPreference: 'Bright indirect light',
    careNote: 'Prefers chunky, airy substrate and letting the upper mix dry before thorough watering.',
  },
  {
    id: 'golden-pothos',
    legacyIndex: 1,
    commonName: 'Golden Pothos',
    latinName: 'Epipremnum aureum',
    dryThreshold: 25,
    leafShape: 'heart',
    lightPreference: 'Medium to bright indirect',
    careNote: 'Resilient trailing foliage that tolerates moderate drying between waterings.',
  },
  {
    id: 'snake-plant',
    legacyIndex: 2,
    commonName: 'Snake Plant',
    latinName: 'Dracaena trifasciata',
    dryThreshold: 14,
    leafShape: 'spear',
    lightPreference: 'Low to bright indirect',
    careNote: 'Stores moisture in upright succulent blades; requires deep drying to avoid root rot.',
  },
  {
    id: 'spider-plant',
    legacyIndex: 3,
    commonName: 'Spider Plant',
    latinName: 'Chlorophytum comosum',
    dryThreshold: 24,
    leafShape: 'ribbon',
    lightPreference: 'Bright indirect light',
    careNote: 'Fleshy tuberous roots handle light drying well; sensitive to soggy saucers.',
  },
  {
    id: 'aloe-vera',
    legacyIndex: 4,
    commonName: 'Aloe Vera',
    latinName: 'Aloe vera',
    dryThreshold: 12,
    leafShape: 'rosette',
    lightPreference: 'Bright sun to bright indirect',
    careNote: 'Desert succulent rosette needing thorough dry-down and fast-draining gritty mix.',
  },
  {
    id: 'areca-palm',
    legacyIndex: 5,
    commonName: 'Areca Palm',
    latinName: 'Dypsis lutescens',
    dryThreshold: 30,
    leafShape: 'palm',
    lightPreference: 'Bright filtered light',
    careNote: 'Appreciates evenly light moisture and steady humidity without standing water.',
  },
  {
    id: 'peacock-plant',
    legacyIndex: 6,
    commonName: 'Peacock Plant',
    latinName: 'Goeppertia makoyana',
    dryThreshold: 34,
    leafShape: 'oval',
    lightPreference: 'Gentle medium indirect',
    careNote: 'Moisture-sensitive foliage that prefers consistent lightly damp mix and soft humidity.',
  },
  {
    id: 'fiddle-leaf-fig',
    legacyIndex: 7,
    commonName: 'Fiddle-Leaf Fig',
    latinName: 'Ficus lyrata',
    dryThreshold: 27,
    leafShape: 'fiddle',
    lightPreference: 'Bright steady indirect',
    careNote: 'Dislikes soggy roots and cold drafts; benefits from steady drying cycles.',
  },
];

export const UNKNOWN_SPECIES_PROFILE: SpeciesProfile = {
  id: UNKNOWN_SPECIES_ID,
  legacyIndex: null,
  commonName: 'Unknown species',
  latinName: 'Unconfirmed specimen (fallback fixture)',
  dryThreshold: UNKNOWN_FALLBACK_THRESHOLD,
  leafShape: 'unknown',
  lightPreference: 'Unverified',
  careNote:
    'Conservative fallback fixture (22% dry threshold). Water volume estimates are held until a species is confirmed.',
  isFallbackFixture: true,
};

export const ALL_SPECIES_WITH_UNKNOWN: SpeciesProfile[] = [
  ...SPECIES_REGISTRY,
  UNKNOWN_SPECIES_PROFILE,
];

export function getSpeciesById(speciesId: string): SpeciesProfile {
  if (speciesId === UNKNOWN_SPECIES_ID) return UNKNOWN_SPECIES_PROFILE;
  return (
    SPECIES_REGISTRY.find((s) => s.id === speciesId) ?? UNKNOWN_SPECIES_PROFILE
  );
}

export function speciesIdFromLegacyIndex(index: unknown): string {
  if (typeof index === 'string') {
    if (index === UNKNOWN_SPECIES_ID) return UNKNOWN_SPECIES_ID;
    const byId = SPECIES_REGISTRY.find((s) => s.id === index);
    if (byId) return byId.id;
    const parsed = Number(index);
    if (Number.isInteger(parsed) && SPECIES_REGISTRY[parsed]) {
      return SPECIES_REGISTRY[parsed].id;
    }
    return UNKNOWN_SPECIES_ID;
  }
  if (typeof index === 'number' && Number.isInteger(index) && SPECIES_REGISTRY[index]) {
    return SPECIES_REGISTRY[index].id;
  }
  return UNKNOWN_SPECIES_ID;
}

export function createDefaultInput(speciesId = 'monstera'): CareInput {
  return {
    speciesId,
    moisture: '21',
    temp: '23',
    humidity: '52',
    light: 'bright',
    mix: 'standard',
    pot: '2',
    drain: 'yes',
    soil: 'dry',
    symptom: 'none',
    age: '2',
    days: '7',
    lens: '',
    inputSource: 'fixture',
    updatedAt: new Date().toISOString(),
  };
}

export function createBlankInput(speciesId = 'monstera'): CareInput {
  return {
    speciesId,
    moisture: '',
    temp: '',
    humidity: '',
    light: '',
    mix: '',
    pot: '',
    drain: '',
    soil: '',
    symptom: '',
    age: '',
    days: '',
    lens: '',
    inputSource: 'manual',
    updatedAt: new Date().toISOString(),
  };
}

export const INPUT_UNITS = {
  moisture: '%' as const,
  temp: '°C' as const,
  humidity: '%' as const,
  pot: 'L' as const,
  age: 'hours' as const,
  days: 'days' as const,
  waterAmount: 'mL' as const,
};

export interface NumericRangeRule {
  min: number;
  max: number;
  step: number;
  unit: string;
  label: string;
}

export const NUMERIC_RANGES: Record<
  'moisture' | 'temp' | 'humidity' | 'pot' | 'age' | 'days',
  NumericRangeRule
> = {
  moisture: { min: 0, max: 100, step: 1, unit: '%', label: 'Soil moisture' },
  temp: { min: -20, max: 65, step: 1, unit: '°C', label: 'Temperature' },
  humidity: { min: 0, max: 100, step: 1, unit: '%', label: 'Humidity' },
  pot: { min: 0.1, max: 100, step: 0.1, unit: 'L', label: 'Pot volume' },
  age: { min: 0, max: 10000, step: 1, unit: 'hours', label: 'Sensor age' },
  days: { min: 0, max: 1000, step: 0.1, unit: 'days', label: 'Days since watering' },
};

export function validateNumericField(
  field: keyof typeof NUMERIC_RANGES,
  rawValue: string
): string | null {
  if (rawValue === '') return null; // Empty explicitly means Unknown
  const n = Number(rawValue);
  const spec = NUMERIC_RANGES[field];
  if (Number.isNaN(n)) {
    return `${spec.label} must be a valid number (${spec.min} to ${spec.max} ${spec.unit}).`;
  }
  if (n < spec.min || n > spec.max) {
    return `${spec.label} must stay between ${spec.min} and ${spec.max} ${spec.unit}.`;
  }
  return null;
}

/**
 * Exact 31 ordered care rules ported directly from supplied engine_affb2871.js.
 * Precedence order is strictly preserved: the first matching rule controls the recommendation.
 */
export const CARE_RULES: CareRuleDefinition[] = [
  {
    id: 'standing',
    order: 1,
    status: 'Standing water',
    level: 'Emergency',
    action: 'Empty the saucer and check drainage.',
    triggerSummary: 'Visible symptom is standing water',
    triggerRationale: 'Pooled water blocks root oxygenation and rapidly accelerates rot.',
    suggestedCareAdjustment: 'Hold all watering, pour off saucer water immediately, and elevate the pot on pebbles or unblocked feet until excess drains.',
    timingLabel: 'Act right away',
    reachable: true,
    expressionCue: 'Distressed wide eyes, frowning rescue alert, saucer warning',
    match: (p) => p.symptom === 'standing',
  },
  {
    id: 'rot',
    order: 2,
    status: 'Possible root rot',
    level: 'Emergency',
    action: 'Pause watering and inspect the roots.',
    triggerSummary: 'Visible symptom is suspected root rot',
    triggerRationale: 'Decaying roots cannot absorb water safely; adding moisture worsens infection.',
    suggestedCareAdjustment: 'Suspend watering schedule, unpot to trim dark mushy roots, and repot into fresh airy mix before resuming light hydration.',
    timingLabel: 'Act right away',
    reachable: true,
    expressionCue: 'Distressed drooping foliage, tense frown',
    match: (p) => p.symptom === 'rot',
  },
  {
    id: 'freeze',
    order: 3,
    status: 'Cold shock',
    level: 'Emergency',
    action: 'Move the plant away from the cold source.',
    triggerSummary: 'Temperature is 5 °C or lower',
    triggerRationale: 'Near-freezing air damages cell walls in tropical foliage and stalls root uptake.',
    suggestedCareAdjustment: 'Relocate to a warmer interior spot (16–24 °C), hold cold waterings, and insulate away from glass or winter drafts.',
    timingLabel: 'Act right away',
    reachable: true,
    expressionCue: 'Shivering posture, worried expression',
    match: (p) => p.temp !== '' && +p.temp <= 5,
  },
  {
    id: 'heat',
    order: 4,
    status: 'Extreme heat',
    level: 'Emergency',
    action: 'Move the plant away from direct heat.',
    triggerSummary: 'Temperature is 40 °C or higher',
    triggerRationale: 'Severe heat stress spikes transpiration faster than roots can replenish moisture.',
    suggestedCareAdjustment: 'Shift into cooler bright shade immediately, increase gentle airflow, and re-check soil moisture once foliage cools.',
    timingLabel: 'Act right away',
    reachable: true,
    expressionCue: 'Overheated droop, strained frown',
    match: (p) => p.temp !== '' && +p.temp >= 40,
  },
  {
    id: 'flood',
    order: 5,
    status: 'Saturated soil',
    level: 'Emergency',
    action: 'Pause watering and inspect drainage.',
    triggerSummary: 'Soil moisture is 90% or higher',
    triggerRationale: 'Near-total saturation displaces air pockets needed for healthy root respiration.',
    suggestedCareAdjustment: 'Override watering to hold for several days, blot drainage holes with paper towels, and verify airflow until moisture drops below 70%.',
    timingLabel: 'Act right away',
    reachable: true,
    expressionCue: 'Waterlogged concern, emergency alert',
    match: (p) => p.moisture !== '' && +p.moisture >= 90,
  },
  {
    id: 'missing',
    order: 6,
    status: 'Moisture missing',
    level: 'Check',
    action: 'Take a soil reading before watering.',
    triggerSummary: 'Soil moisture reading is blank / unknown',
    triggerRationale: 'Without a moisture value, the engine cannot distinguish dry-down from wet substrate.',
    suggestedCareAdjustment: 'Perform a 5 cm finger test or insert a probe, log the reading manually, and only water if the root zone feels dry.',
    timingLabel: 'Check before watering',
    reachable: true,
    expressionCue: 'Curious tilted gaze, raised brow',
    match: (p) => p.moisture === '',
  },
  {
    id: 'stale',
    order: 7,
    status: 'Stale sensor',
    level: 'Check',
    action: 'Retake the soil reading.',
    triggerSummary: 'Sensor reading age exceeds 24 hours',
    triggerRationale: 'Evaporation or unlogged watering over 24+ hours makes older readings unreliable.',
    suggestedCareAdjustment: 'Hold automated water volume until a fresh reading is taken or verified by hand, then re-evaluate with sensor age set to 0–2 hours.',
    timingLabel: 'Refresh reading first',
    reachable: true,
    expressionCue: 'Thoughtful squint, awaiting fresh reading',
    match: (p) => p.age !== '' && +p.age > 24,
  },
  {
    id: 'conflict',
    order: 8,
    status: 'Conflicting observations',
    level: 'Check',
    action: 'Check soil beneath the surface and retake the reading.',
    triggerSummary:
      'Soil feels wet while moisture <= dry threshold, OR soil feels dry while moisture >= 65%',
    triggerRationale: 'Sensor output directly contradicts tactile owner inspection, indicating probe drift or uneven wetting.',
    suggestedCareAdjustment: 'Trust the deeper root-ball finger check over the probe, reseat the sensor in compacted mix, and hold watering until both agree.',
    timingLabel: 'Verify soil before acting',
    reachable: true,
    expressionCue: 'Puzzled asymmetrical brows, cautious look',
    match: (p, t) =>
      (p.soil === 'wet' && +p.moisture <= t) ||
      (p.soil === 'dry' && +p.moisture >= 65),
  },
  {
    id: 'drain',
    order: 9,
    status: 'Drainage blocked or absent',
    level: 'Check',
    action: 'Confirm the pot can drain.',
    triggerSummary: 'Pot drainage is set to No',
    triggerRationale: 'Sealed pots trap excess water at the bottom where standard trial volumes can cause root rot.',
    suggestedCareAdjustment: 'Skip full-volume watering; either transfer into a nursery pot with drainage holes or apply reduced, measured small-sip watering manually.',
    timingLabel: 'Inspect pot before watering',
    reachable: true,
    expressionCue: 'Cautious expression, slight protective curl',
    match: (p) => p.drain === 'no',
  },
  {
    id: 'unknown',
    order: 10,
    status: 'Drainage unknown',
    level: 'Check',
    action: 'Check for drainage holes.',
    triggerSummary: 'Pot drainage field is blank / unknown',
    triggerRationale: 'Unknown pot drainage prevents safe calculation of runoff-tolerant water volume.',
    suggestedCareAdjustment: 'Lift the cachepot to verify an open bottom hole, update Drainage to Yes or No, and hold volume estimates until confirmed.',
    timingLabel: 'Inspect pot before watering',
    reachable: true,
    expressionCue: 'Inquisitive look, checking status',
    match: (p) => !p.drain,
  },
  {
    id: 'sensor',
    order: 11,
    status: 'Sensor extreme',
    level: 'Check',
    action: 'Verify the probe placement.',
    triggerSummary: 'Soil moisture reads exactly 0%',
    triggerRationale: 'An exact 0% spike usually reflects an air pocket, pulled probe, or dead battery rather than bone-dry soil.',
    suggestedCareAdjustment: 'Re-insert the probe firmly into root-level soil and verify by touch before manually overriding with a full watering.',
    timingLabel: 'Verify probe contact',
    reachable: true,
    expressionCue: 'Surprised wide gaze on 0% probe spike',
    match: (p) => +p.moisture === 0,
  },
  {
    id: 'repeat',
    order: 12,
    status: 'Watered recently',
    level: 'Check',
    action: 'Recheck before adding more water.',
    triggerSummary: 'Days since last watering is under 1 day',
    triggerRationale: 'Freshly poured water takes hours to distribute evenly through dry peat or bark.',
    suggestedCareAdjustment: 'Wait at least 24 hours for moisture to equalize before overriding; only top up if substrate was hydrophobic and water ran straight through.',
    timingLabel: 'Pause and recheck',
    reachable: true,
    expressionCue: 'Cautious sideways glance',
    match: (p) => p.days !== '' && +p.days < 1,
  },
  {
    id: 'wiltwet',
    order: 13,
    status: 'Wilting in wet soil',
    level: 'Check',
    action: 'Inspect roots and check for standing water.',
    triggerSummary: 'Visible wilting while moisture is 65% or higher',
    triggerRationale: 'Drooping foliage alongside wet substrate signals root suffocation or vascular damage rather than thirst.',
    suggestedCareAdjustment: 'Do not water despite the droop—check roots for rot, improve drainage and airflow, and let the mix dry back toward mid-range.',
    timingLabel: 'Inspect roots today',
    reachable: true,
    expressionCue: 'Drooping stems, worried brow',
    match: (p) => p.symptom === 'wilt' && +p.moisture >= 65,
  },
  {
    id: 'pest',
    order: 14,
    status: 'Possible pests',
    level: 'Today',
    action: 'Inspect the undersides of leaves.',
    triggerSummary: 'Visible symptom is possible pests',
    triggerRationale: 'Pests spread quickly across indoor collections and take priority over routine watering cues.',
    suggestedCareAdjustment: 'Isolate the plant from nearby specimens, rinse foliage or wipe leaf undersides with mild insecticidal soap, and log follow-up.',
    timingLabel: 'Check today',
    reachable: true,
    expressionCue: 'Alert wide eyes, attentive leaf posture',
    match: (p) => p.symptom === 'pests',
  },
  {
    id: 'drywilt',
    order: 15,
    status: 'Dry soil with wilting',
    level: 'Today',
    action: 'Confirm dryness, then follow the trial watering plan.',
    triggerSummary: 'Visible wilting and moisture <= species dry threshold',
    triggerRationale: 'Turgor loss combined with sub-threshold moisture confirms acute dehydration.',
    suggestedCareAdjustment: 'Water slowly in two passes or bottom-soak for 15 minutes so dry mix rehydrates evenly, then drain the saucer completely.',
    timingLabel: 'Water today after soil check',
    reachable: true,
    expressionCue: 'Thirsty droop, soft pleading look',
    match: (p, t) => p.symptom === 'wilt' && +p.moisture <= t,
  },
  {
    id: 'verydry',
    order: 16,
    status: 'Very dry soil',
    level: 'Today',
    action: 'Confirm dryness, then follow the trial watering plan.',
    triggerSummary: 'Soil moisture is more than 10 points below dry threshold',
    triggerRationale: 'Substrate has dried far past the species target and may begin shrinking away from pot walls.',
    suggestedCareAdjustment: 'Apply the trial estimate slowly in pulses (or bottom-water briefly) to prevent channeling down the pot edges, then verify recovery.',
    timingLabel: 'Water today',
    reachable: true,
    expressionCue: 'Thirsty droop, ready for water',
    match: (p, t) => +p.moisture < t - 10,
  },
  {
    id: 'dry',
    order: 17,
    status: 'Watering due',
    level: 'Today',
    action: 'Confirm dryness, then follow the trial watering plan.',
    triggerSummary: 'Soil moisture is at or below species dry threshold',
    triggerRationale: 'Moisture reached the species dry-down target with no blocking alerts or conflicts.',
    suggestedCareAdjustment: 'Pour the trial volume evenly around the root zone; adjust slightly down by 10–20% in cool winter rooms or slightly up in active summer growth.',
    timingLabel: 'Water today',
    reachable: true,
    expressionCue: 'Gentle thirsty lean, hopeful expression',
    match: (p, t) => +p.moisture <= t,
  },
  {
    id: 'wet',
    order: 18,
    status: 'Soil too wet',
    level: 'Check',
    action: 'Let the mix drain and check again tomorrow.',
    triggerSummary: 'Soil moisture is 75% to 89%',
    triggerRationale: 'Elevated moisture slows root gas exchange even without emergency pooling.',
    suggestedCareAdjustment: 'Defer watering and move temporarily into brighter indirect light or gentle air circulation to speed drying; consider a chunkier mix next repot.',
    timingLabel: 'Hold water · recheck tomorrow',
    reachable: true,
    expressionCue: 'Full cheeks, resting cautiously',
    match: (p) => +p.moisture >= 75,
  },
  {
    id: 'yellow',
    order: 19,
    status: 'Yellowing leaves',
    level: 'Check',
    action: 'Review recent watering and light.',
    triggerSummary: 'Visible symptom is yellowing leaves',
    triggerRationale: 'Chlorosis often traces back to chronic overwatering, low light, or natural aging of lower leaves.',
    suggestedCareAdjustment: 'Extend the dry-down window by 2–3 days if soil stays damp long, verify bright indirect light, and prune fully yellow lower leaves.',
    timingLabel: 'Review conditions',
    reachable: true,
    expressionCue: 'Subtle concerned brow, warm leaf tint',
    match: (p) => p.symptom === 'yellow',
  },
  {
    id: 'wilt',
    order: 20,
    status: 'Wilting observed',
    level: 'Check',
    action: 'Inspect leaves, roots and soil before acting.',
    triggerSummary: 'Visible wilting with mid-range moisture',
    triggerRationale: 'Wilting while soil reads mid-range can mean uneven dry pockets, transplant shock, or stem stress.',
    suggestedCareAdjustment: 'Probe two opposite sides of the pot before deciding—spot-water only if a hidden dry pocket is found; otherwise hold water and reduce heat/glare.',
    timingLabel: 'Inspect before watering',
    reachable: true,
    expressionCue: 'Soft drooping leaves, attentive gaze',
    match: (p) => p.symptom === 'wilt',
  },
  {
    id: 'tips',
    order: 21,
    status: 'Brown leaf tips',
    level: 'Monitor',
    action: 'Check humidity and watering history.',
    triggerSummary: 'Visible symptom is brown leaf tips',
    triggerRationale: 'Crisp tips typically stem from dry indoor air, inconsistent drying swings, or mineral buildup.',
    suggestedCareAdjustment: 'Keep watering on schedule rather than overwatering; group plants or raise ambient humidity, and flush with filtered water if salts accumulate.',
    timingLabel: 'Monitor this week',
    reachable: true,
    expressionCue: 'Calm observant gaze',
    match: (p) => p.symptom === 'tips',
  },
  {
    id: 'burn',
    order: 22,
    status: 'Leaf scorch suspected',
    level: 'Check',
    action: 'Move away from intense direct light and reassess.',
    triggerSummary: 'Visible symptom is leaf scorch',
    triggerRationale: 'Bleached or crisp patches indicate direct sun intensity exceeding the species tolerance.',
    suggestedCareAdjustment: 'Pull the pot 1–2 meters back from the window or filter glare with a sheer curtain; do not compensate with extra water.',
    timingLabel: 'Adjust light placement',
    reachable: true,
    expressionCue: 'Squinting eyes away from glare',
    match: (p) => p.symptom === 'scorch',
  },
  {
    id: 'hot',
    order: 23,
    status: 'Warm conditions',
    level: 'Monitor',
    action: 'Check soil sooner as it may dry faster.',
    triggerSummary: 'Temperature is 30 °C to 39 °C',
    triggerRationale: 'Elevated room heat speeds pot evaporation and shortens the interval between waterings.',
    suggestedCareAdjustment: 'No immediate water override needed—shorten your next moisture check to 24 hours and keep foliage out of hot midday sun.',
    timingLabel: 'Recheck sooner than usual',
    reachable: true,
    expressionCue: 'Warm relaxed expression, slight sway',
    match: (p) => p.temp !== '' && +p.temp >= 30,
  },
  {
    id: 'cool',
    order: 24,
    status: 'Cool conditions',
    level: 'Monitor',
    action: 'Check the plant for drafts.',
    triggerSummary: 'Temperature is 6 °C to 12 °C',
    triggerRationale: 'Cool ambient air slows plant metabolism and water uptake, increasing soggy-root risk.',
    suggestedCareAdjustment: 'Delay watering until soil dries deeper than usual, keep away from drafty sills or AC vents, and use room-temperature water when due.',
    timingLabel: 'Monitor drafts',
    reachable: true,
    expressionCue: 'Cozy tucked posture, calm eyes',
    match: (p) => p.temp !== '' && +p.temp < 13,
  },
  {
    id: 'humid',
    order: 25,
    status: 'High humidity',
    level: 'Monitor',
    action: 'Check airflow around the foliage.',
    triggerSummary: 'Ambient humidity is 80% or higher',
    triggerRationale: 'Very humid air slows transpiration and can invite fungal spots if leaves stay stagnant.',
    suggestedCareAdjustment: 'Avoid misting, add gentle room airflow, and expect longer intervals between waterings.',
    timingLabel: 'Monitor airflow',
    reachable: true,
    expressionCue: 'Dewy serene smile',
    match: (p) => p.humidity !== '' && +p.humidity >= 80,
  },
  {
    id: 'air',
    order: 26,
    status: 'Low humidity',
    level: 'Monitor',
    action: 'Inspect for dry leaf edges.',
    triggerSummary: 'Ambient humidity is below 30%',
    triggerRationale: 'Dry heating or AC air accelerates moisture loss from thin-leafed tropical species.',
    suggestedCareAdjustment: 'Keep away from radiator vents, cluster with neighboring plants or run a nearby humidifier, and check soil a day earlier than usual.',
    timingLabel: 'Monitor foliage edges',
    reachable: true,
    expressionCue: 'Gentle blink, dry-air check',
    match: (p) => p.humidity !== '' && +p.humidity < 30,
  },
  {
    id: 'sun',
    order: 27,
    status: 'Direct sun',
    level: 'Monitor',
    action: 'Check the leaves for heat stress.',
    triggerSummary: 'Light exposure is set to direct sun',
    triggerRationale: 'Unfiltered sun rays warm pots quickly and can stress shade-adapted foliage.',
    suggestedCareAdjustment: 'Watch leaf blades during peak afternoon hours; diffuse harsh noon sun for tropical species, or keep bright sun for Aloe and Snake Plant.',
    timingLabel: 'Watch leaf warmth',
    reachable: true,
    expressionCue: 'Sunlit serene squint',
    match: (p) => p.light === 'direct',
  },
  {
    id: 'shade',
    order: 28,
    status: 'Low light',
    level: 'Monitor',
    action: 'Review the plant’s placement.',
    triggerSummary: 'Light exposure is set to low light',
    triggerRationale: 'Reduced light slows photosynthesis and water consumption, making routine schedules too frequent.',
    suggestedCareAdjustment: 'Stretch watering intervals and let the upper soil dry slightly further, or move closer to a bright indirect window if growth stalls.',
    timingLabel: 'Review spot over time',
    reachable: true,
    expressionCue: 'Quiet shade-resting expression',
    match: (p) => p.light === 'low',
  },
  {
    id: 'soon',
    order: 29,
    status: 'Approaching dry',
    level: 'Monitor',
    action: 'Check soil again tomorrow.',
    triggerSummary: 'Soil moisture is within 6% above the dry threshold',
    triggerRationale: 'Moisture is nearing the dry-down floor but still has a small buffer.',
    suggestedCareAdjustment: 'Hold watering today unless you are leaving for several days—if traveling, a light early watering (~50% trial estimate) is a safe manual override.',
    timingLabel: 'Check again tomorrow',
    reachable: true,
    expressionCue: 'Attentive calm smile',
    match: (p, t) => +p.moisture <= t + 6,
  },
  {
    id: 'moist',
    order: 30,
    status: 'Recently moist',
    level: 'Monitor',
    action: 'Wait and check the soil again later.',
    triggerSummary: 'Soil moisture is 60% to 74%',
    triggerRationale: 'The root zone still holds plenty of available moisture from recent watering.',
    suggestedCareAdjustment: 'No manual override needed—skip watering and recheck in 2–4 days depending on pot size and room warmth.',
    timingLabel: 'Wait and recheck later',
    reachable: true,
    expressionCue: 'Refreshed peaceful smile',
    match: (p) => +p.moisture >= 60,
  },
  {
    id: 'steady',
    order: 31,
    status: 'Moisture in range',
    level: 'Routine',
    action: 'Wait and check the soil on your next round.',
    triggerSummary: 'Default state when no higher-priority alerts match',
    triggerRationale: 'Moisture, environment, drainage, and observations all fall comfortably inside healthy bounds.',
    suggestedCareAdjustment: 'No override recommended—maintain current placement, light, and routine check cadence.',
    timingLabel: 'Next routine round',
    reachable: true,
    expressionCue: 'Content, gently swaying indoor specimen',
    match: () => true,
  },
];

const MISSING_FIELD_META: Array<{
  key: keyof CareInput;
  label: string;
  whyItHelps: string;
}> = [
  {
    key: 'moisture',
    label: 'Soil moisture (%)',
    whyItHelps: 'Needed to decide whether the soil is dry, in range, or saturated.',
  },
  {
    key: 'temp',
    label: 'Temperature (°C)',
    whyItHelps: 'Checks for cold shock, extreme heat, or faster evaporation.',
  },
  {
    key: 'humidity',
    label: 'Humidity (%)',
    whyItHelps: 'Flags dry-air edge stress or stagnant high-humidity airflow.',
  },
  {
    key: 'light',
    label: 'Light',
    whyItHelps: 'Explains drying speed, shade stress, or direct sun exposure.',
  },
  {
    key: 'mix',
    label: 'Soil mix',
    whyItHelps:
      'Adjusts Candidate dry threshold (+3% airy / -3% dense) and validates trial volume.',
  },
  {
    key: 'pot',
    label: 'Pot volume (L)',
    whyItHelps: 'Required to scale a trial watering amount in mL.',
  },
  {
    key: 'drain',
    label: 'Drainage',
    whyItHelps: 'Confirms excess water can escape before recommending watering.',
  },
  {
    key: 'soil',
    label: 'Owner soil check',
    whyItHelps: 'Cross-checks the sensor reading to catch probe conflicts.',
  },
  {
    key: 'age',
    label: 'Sensor age (hours)',
    whyItHelps: 'Verifies whether the moisture reading is fresh (24h or newer).',
  },
  {
    key: 'days',
    label: 'Days since watering',
    whyItHelps: 'Prevents accidental repeat watering within 24 hours.',
  },
];

function buildShortReason(
  rule: CareRuleDefinition,
  input: CareInput,
  threshold: number,
  species: SpeciesProfile
): string {
  const mText = input.moisture === '' ? 'unknown' : `${input.moisture}%`;
  switch (rule.id) {
    case 'standing':
      return 'Standing water in the saucer deprives roots of oxygen and overrides routine schedules.';
    case 'rot':
      return 'Suspected root rot requires halting water immediately until root tissue is inspected.';
    case 'freeze':
      return `Ambient temperature (${input.temp} °C) is at or below the 5 °C cold-shock threshold.`;
    case 'heat':
      return `Ambient temperature (${input.temp} °C) reached the 40 °C extreme-heat ceiling.`;
    case 'flood':
      return `Soil moisture (${mText}) is at or above 90%, indicating saturated substrate.`;
    case 'missing':
      return 'No soil moisture measurement is recorded, so watering cannot be safely judged.';
    case 'stale':
      return `The sensor reading is ${input.age} hours old (over the 24-hour freshness limit).`;
    case 'conflict':
      return input.soil === 'wet'
        ? `Owner soil feel is wet, conflicting with the low ${mText} sensor reading (threshold ${threshold}%).`
        : `Owner soil feel is dry, conflicting with the high ${mText} sensor reading (65%+).`;
    case 'drain':
      return 'Pot drainage is marked unavailable, creating a waterlogging risk.';
    case 'unknown':
      return 'Drainage status is unknown; verify drainage holes before adding water.';
    case 'sensor':
      return 'A 0% reading often indicates an unseated probe or air gap rather than true moisture.';
    case 'repeat':
      return `Last watering was ${input.days} days ago (under 24 hours); wait before re-watering.`;
    case 'wiltwet':
      return `Foliage is wilting while moisture reads ${mText} (65%+), pointing toward root stress rather than thirst.`;
    case 'pest':
      return 'Possible pests were reported; inspect leaf undersides before resuming routine care.';
    case 'drywilt':
      return `Soil moisture (${mText}) is at or below ${species.commonName}’s ${threshold}% dry threshold alongside wilting.`;
    case 'verydry':
      return `Soil moisture (${mText}) dropped more than 10% below the ${threshold}% dry threshold.`;
    case 'dry':
      return `Soil moisture (${mText}) is at or below the ${threshold}% dry threshold for ${species.commonName}.`;
    case 'wet':
      return `Soil moisture (${mText}) is elevated (75%–89%); allow drying before watering.`;
    case 'yellow':
      return 'Yellowing foliage warrants checking recent watering cadence and light exposure.';
    case 'wilt':
      return 'Wilting was noted with mid-range moisture; inspect stems, soil, and roots first.';
    case 'tips':
      return 'Brown leaf tips often track low humidity or irregular moisture swings.';
    case 'burn':
      return 'Suspected leaf scorch points to overly intense direct light.';
    case 'hot':
      return `Warm conditions (${input.temp} °C) accelerate pot evaporation.`;
    case 'cool':
      return `Cool conditions (${input.temp} °C) slow root uptake and expose the plant to drafts.`;
    case 'humid':
      return `High ambient humidity (${input.humidity}%) slows drying; ensure gentle air movement.`;
    case 'air':
      return `Low ambient humidity (${input.humidity}%) increases transpiration at leaf margins.`;
    case 'sun':
      return 'Direct sun increases leaf temperature and moisture demand.';
    case 'shade':
      return 'Low light slows growth and extends the time between waterings.';
    case 'soon':
      return `Soil moisture (${mText}) is within 6% of the ${threshold}% dry threshold.`;
    case 'moist':
      return `Soil moisture (${mText}) remains comfortably moist (60%–74%).`;
    default:
      return `Soil moisture (${mText}) is well within range above the ${threshold}% dry threshold.`;
  }
}

/**
 * Single authoritative deterministic evaluator shared across:
 * Care Simulator, Canvas Character, Saved Frozen Trials, and Model Lab Rule Comparison.
 */
export function evaluateCare(
  input: CareInput,
  version: RuleVersion = 'Candidate',
  engineSource?: string
): CareResult {
  const species = getSpeciesById(input.speciesId);
  const isUnknownSpecies = Boolean(species.isFallbackFixture);

  const mixAdjustment =
    version === 'Candidate'
      ? input.mix === 'airy'
        ? 3
        : input.mix === 'dense'
          ? -3
          : 0
      : 0;

  const threshold = species.dryThreshold + mixAdjustment;
  const thresholdBasis = isUnknownSpecies
    ? `${species.dryThreshold}% conservative unknown-species fallback fixture${
        mixAdjustment !== 0 ? ` (${mixAdjustment > 0 ? '+' : ''}${mixAdjustment}% ${input.mix} mix)` : ''
      }`
    : `${species.commonName} base ${species.dryThreshold}%${
        mixAdjustment !== 0
          ? ` ${mixAdjustment > 0 ? '+' : ''}${mixAdjustment}% (${input.mix} mix in ${version})`
          : version === 'Baseline'
            ? ' (Baseline ignores mix offset)'
            : ' (standard/unset mix)'
      }`;

  const hits = CARE_RULES.filter((rule) => rule.match(input, threshold));
  const primary = hits[0] ?? CARE_RULES[CARE_RULES.length - 1];

  const missing: MissingFieldAdvice[] = MISSING_FIELD_META.filter(
    (m) => input[m.key] === ''
  );

  const flags: ReviewFlag[] = [];
  if (primary.level === 'Emergency' || primary.level === 'Check') {
    flags.push({
      code: `rule:${primary.id}`,
      message: `Manual review of ${primary.status.toLowerCase()}`,
      sourceRuleOrInput: `Rule #${primary.order} (${primary.id})`,
    });
  }
  if (isUnknownSpecies) {
    flags.push({
      code: 'species:unknown',
      message: 'Species unconfirmed — conservative fallback threshold in use; trial water volume held',
      sourceRuleOrInput: 'Plant profile (species = unknown)',
    });
  }
  if (missing.length > 0) {
    flags.push({
      code: 'inputs:missing',
      message: `Verify missing inputs (${missing.length})`,
      sourceRuleOrInput: missing.map((m) => m.label).join(', '),
    });
  }
  if (input.lens !== '' && +input.lens < 70) {
    flags.push({
      code: 'lens:low-confidence',
      message: 'Confirm species from lens result (confidence below 70%)',
      sourceRuleOrInput: `Lens confidence = ${input.lens}%`,
    });
  }

  const wateringRuleActive = ['drywilt', 'verydry', 'dry'].includes(primary.id);
  const potVal = Number(input.pot);
  const hasCompleteWateringEvidence =
    wateringRuleActive &&
    !isUnknownSpecies &&
    input.pot !== '' &&
    !Number.isNaN(potVal) &&
    potVal > 0 &&
    input.age !== '' &&
    input.days !== '' &&
    input.mix !== '' &&
    input.soil !== 'wet' &&
    (input.lens === '' || +input.lens >= 70);

  const multiplier = version === 'Candidate' ? 65 : 55;
  const ml = hasCompleteWateringEvidence ? Math.round(potVal * multiplier) : null;

  let mlExplanation = 'Hold watering — current state does not call for adding water.';
  if (wateringRuleActive) {
    if (ml !== null) {
      mlExplanation = `Trial estimate (${potVal} L × ${multiplier} mL/L in ${version} rules). Confirm soil before pouring.`;
    } else if (isUnknownSpecies) {
      mlExplanation = 'Amount held because species is unconfirmed (unknown-species fallback fixture).';
    } else if (input.lens !== '' && +input.lens < 70) {
      mlExplanation = 'Amount held because attached Lens confidence is below 70%.';
    } else {
      const blockers: string[] = [];
      if (!input.pot || potVal <= 0) blockers.push('pot volume');
      if (input.mix === '') blockers.push('soil mix');
      if (input.age === '') blockers.push('sensor age');
      if (input.days === '') blockers.push('days since watering');
      if (input.soil === 'wet') blockers.push('wet soil feel');
      mlExplanation = `Amount held until ${blockers.join(', ')} ${blockers.length === 1 ? 'is' : 'are'} provided.`;
    }
  }

  const needsReview =
    primary.level === 'Check' ||
    missing.length > 0 ||
    flags.length > 0 ||
    isUnknownSpecies;

  const certaintyLabel = needsReview ? 'Needs review' : 'Complete inputs';
  const certaintyBasis = needsReview
    ? [
        isUnknownSpecies ? 'species unconfirmed (fallback fixture)' : null,
        primary.level === 'Check' ? `${primary.status.toLowerCase()} requires manual check` : null,
        missing.length > 0 ? `${missing.length} observation${missing.length === 1 ? '' : 's'} missing` : null,
        input.lens !== '' && +input.lens < 70 ? `lens confidence ${input.lens}% (< 70%)` : null,
      ]
        .filter(Boolean)
        .join('; ') + ' — heuristic rule basis (no fabricated probability score).'
    : 'All core sensor and owner observations are present and consistent — heuristic rule basis.';

  const trace = [
    primary.status,
    ...hits
      .slice(1)
      .filter((r) => r.id !== 'steady')
      .map((r) => r.status),
  ];

  return {
    ruleId: primary.id,
    ruleOrder: primary.order,
    status: primary.status,
    level: primary.level,
    action: primary.action,
    shortReason: buildShortReason(primary, input, threshold, species),
    timingLabel: primary.timingLabel,
    ml,
    mlExplanation,
    threshold,
    thresholdBasis,
    missing,
    flags,
    certaintyLabel,
    certaintyBasis,
    trace,
    matchedRuleIds: hits.map((h) => h.id),
    ruleVersion: version,
    engineSource: engineSource ?? `Local simulation · ${version}`,
    isUnknownSpeciesFallback: isUnknownSpecies,
    evaluatedAt: new Date().toISOString(),
  };
}

export interface RuleComparisonReport {
  baseline: CareResult;
  candidate: CareResult;
  divergences: string[];
  hasDifferences: boolean;
}

export function compareRuleVersions(
  input: CareInput,
  engineSourcePrefix = 'Local simulation'
): RuleComparisonReport {
  const baseline = evaluateCare(input, 'Baseline', `${engineSourcePrefix} · Baseline`);
  const candidate = evaluateCare(input, 'Candidate', `${engineSourcePrefix} · Candidate`);

  const divergences: string[] = [];

  if (baseline.threshold !== candidate.threshold) {
    divergences.push(
      `Dry threshold shifted from ${baseline.threshold}% (Baseline) to ${candidate.threshold}% (Candidate) because Candidate applies a ${
        input.mix === 'airy' ? '+3% airy' : '-3% dense'
      } soil-mix adjustment while Baseline keeps the base species threshold.`
    );
  }
  if (baseline.status !== candidate.status) {
    divergences.push(
      `Status diverged from "${baseline.status}" (${baseline.level}) in Baseline to "${candidate.status}" (${candidate.level}) in Candidate due to the threshold shift crossing the ${
        input.moisture === '' ? 'missing' : `${input.moisture}%`
      } moisture reading.`
    );
  }
  if (baseline.action !== candidate.action) {
    divergences.push(
      `Recommended action changed from "${baseline.action}" to "${candidate.action}".`
    );
  }
  if (baseline.ml !== candidate.ml) {
    const bAmt = baseline.ml === null ? 'Hold watering' : `${baseline.ml} mL`;
    const cAmt = candidate.ml === null ? 'Hold watering' : `${candidate.ml} mL`;
    divergences.push(
      `Trial watering volume changed from ${bAmt} (Baseline, 55 mL/L) to ${cAmt} (Candidate, 65 mL/L).`
    );
  }

  return {
    baseline,
    candidate,
    divergences,
    hasDifferences: divergences.length > 0,
  };
}

export function describeSpeciesChangeImpact(
  previousInput: CareInput,
  newSpeciesId: string,
  version: RuleVersion
): SpeciesChangeImpact {
  const prevSpecies = getSpeciesById(previousInput.speciesId);
  const nextSpecies = getSpeciesById(newSpeciesId);
  const before = evaluateCare(previousInput, version);
  const after = evaluateCare({ ...previousInput, speciesId: newSpeciesId }, version);

  const summaryPoints: string[] = [];
  if (prevSpecies.id !== nextSpecies.id) {
    summaryPoints.push(
      `Species profile updated from ${prevSpecies.commonName} (${prevSpecies.dryThreshold}% base dry threshold) to ${nextSpecies.commonName} (${nextSpecies.dryThreshold}% base dry threshold).`
    );
  }
  if (before.status !== after.status || before.level !== after.level) {
    summaryPoints.push(
      `Current care decision changed from "${before.status}" (${before.level}) to "${after.status}" (${after.level}).`
    );
  } else {
    summaryPoints.push(
      `Current status remained "${after.status}" (${after.level}) under existing readings.`
    );
  }
  if (before.ml !== after.ml) {
    summaryPoints.push(
      `Trial water amount changed from ${before.ml === null ? 'Hold watering' : `${before.ml} mL`} to ${
        after.ml === null ? 'Hold watering' : `${after.ml} mL`
      }.`
    );
  }
  if (prevSpecies.leafShape !== nextSpecies.leafShape) {
    summaryPoints.push(
      `Plant character silhouette switched from ${prevSpecies.leafShape} foliage to ${nextSpecies.leafShape} foliage.`
    );
  }

  return {
    changedAt: new Date().toISOString(),
    previousSpeciesId: prevSpecies.id,
    newSpeciesId: nextSpecies.id,
    summaryPoints,
  };
}

/**
 * Representative test-case fixtures for every one of the 31 rules in Status Catalog,
 * so clicking "Load case in Simulator" reliably triggers that exact rule.
 */
export function buildFixtureForRule(ruleId: string, speciesId: string): CareInput {
  const sp = getSpeciesById(speciesId);
  const t = sp.dryThreshold;
  const base: CareInput = {
    speciesId: sp.id,
    moisture: '45',
    temp: '22',
    humidity: '52',
    light: 'bright',
    mix: 'standard',
    pot: '2',
    drain: 'yes',
    soil: 'damp',
    symptom: 'none',
    age: '2',
    days: '5',
    lens: '',
    inputSource: 'fixture',
    updatedAt: new Date().toISOString(),
  };

  switch (ruleId) {
    case 'standing':
      return { ...base, symptom: 'standing', moisture: '70', soil: 'wet' };
    case 'rot':
      return { ...base, symptom: 'rot', moisture: '78', soil: 'wet' };
    case 'freeze':
      return { ...base, temp: '4' };
    case 'heat':
      return { ...base, temp: '42' };
    case 'flood':
      return { ...base, moisture: '94', soil: 'wet' };
    case 'missing':
      return { ...base, moisture: '', soil: '' };
    case 'stale':
      return { ...base, age: '38', moisture: '35' };
    case 'conflict':
      return { ...base, moisture: String(Math.max(5, t - 4)), soil: 'wet' };
    case 'drain':
      return { ...base, drain: 'no' };
    case 'unknown':
      return { ...base, drain: '' };
    case 'sensor':
      return { ...base, moisture: '0', soil: 'dry' };
    case 'repeat':
      return { ...base, days: '0.4', moisture: '50' };
    case 'wiltwet':
      return { ...base, symptom: 'wilt', moisture: '72', soil: 'wet' };
    case 'pest':
      return { ...base, symptom: 'pests' };
    case 'drywilt':
      return {
        ...base,
        symptom: 'wilt',
        moisture: String(Math.max(4, t - 2)),
        soil: 'dry',
      };
    case 'verydry':
      return {
        ...base,
        moisture: String(Math.max(1, t - 12)),
        soil: 'dry',
      };
    case 'dry':
      return {
        ...base,
        moisture: String(Math.max(2, t - 3)),
        soil: 'dry',
      };
    case 'wet':
      return { ...base, moisture: '80', soil: 'wet' };
    case 'yellow':
      return { ...base, symptom: 'yellow' };
    case 'wilt':
      return { ...base, symptom: 'wilt', moisture: '44' };
    case 'tips':
      return { ...base, symptom: 'tips', humidity: '34' };
    case 'burn':
      return { ...base, symptom: 'scorch', light: 'direct' };
    case 'hot':
      return { ...base, temp: '33' };
    case 'cool':
      return { ...base, temp: '10' };
    case 'humid':
      return { ...base, humidity: '85' };
    case 'air':
      return { ...base, humidity: '22' };
    case 'sun':
      return { ...base, light: 'direct' };
    case 'shade':
      return { ...base, light: 'low' };
    case 'soon':
      return { ...base, moisture: String(t + 3), soil: 'damp' };
    case 'moist':
      return { ...base, moisture: '64', soil: 'damp' };
    case 'steady':
    default:
      return { ...base, moisture: String(Math.min(55, Math.max(t + 12, 42))), soil: 'damp' };
  }
}

export const URGENCY_ORDER: UrgencyLevel[] = [
  'Emergency',
  'Today',
  'Check',
  'Monitor',
  'Routine',
];
