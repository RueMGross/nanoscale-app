const HEX_PACKING_EFFICIENCY = Math.PI / (2 * Math.sqrt(3));
const PROTEIN_DENSITY_G_PER_CM3 = 1.35;
const AVOGADRO = 6.02214076e23;
const COUNT_SLIDER_MAX = 100;
const SWEEP_POINT_COUNT = 17;
const SWEEP_REPEAT_CAP = 8;
const LITERATURE_BENCHMARKS = {
  plasmaEvReferenceDiameterNm: 90,
  plasmaEvDetectedTetraspaninLow: 16,
  plasmaEvDetectedTetraspaninHigh: 28,
  crowdingCoverageModerate: 0.1,
  crowdingCoverageHigh: 0.2,
  crowdingCoverageSevere: 0.3,
  membraneDyeQuenchingModerateMolPercent: 1,
  membraneDyeQuenchingHighMolPercent: 2,
  membraneDyeQuenchingSevereMolPercent: 7,
};
const RISK_ORDER = {
  none: -1,
  low: 0,
  moderate: 1,
  high: 2,
  severe: 3,
};
const ORDER_TO_RISK = ["low", "moderate", "high", "severe"];
const TARGET_CLASS_PROFILES = {
  protein: {
    label: "Protein target",
    proximityNote: "Steric packing is usually the first concern; inter-probe homo-FRET is typically secondary unless the EV is very small or the target is unusually dense.",
  },
  glycolipid: {
    label: "Glycolipid target",
    proximityNote: "High ligand abundance can make probe supply and local packing matter before the whole EV appears saturated.",
  },
  membraneDye: {
    label: "Bulk membrane dye",
    proximityNote: "Membrane dyes are the regime where fluorophore proximity and self-quenching have the strongest empirical support.",
  },
};
const DISTRIBUTION_PROFILES = {
  uniform: {
    label: "Uniform / optimistic",
    clusterLigandFraction: 0,
    clusterAreaFraction: 0,
  },
  clusteredMild: {
    label: "Mild clustering",
    clusterLigandFraction: 0.3,
    clusterAreaFraction: 0.15,
  },
  clusteredStrong: {
    label: "Strong clustering",
    clusterLigandFraction: 0.3,
    clusterAreaFraction: 0.1,
  },
};

const LIGAND_PRESETS = [
  {
    id: "phospholipid",
    label: "Phospholipid headgroup",
    suggestedFootprintNm: 0.8,
    note: "Useful when the ligand is the membrane lipid itself. Counts can reach tens of thousands per particle.",
  },
  {
    id: "glycolipid",
    label: "Glycolipid / ganglioside-like",
    suggestedFootprintNm: 1.2,
    note: "Small but not minimal membrane ligand footprint.",
  },
  {
    id: "globular50",
    label: "Globular protein ~50 kDa",
    mwKDa: 50,
    suggestedFootprintNm: 4.3,
    note: "Equivalent compact-protein estimate.",
  },
  {
    id: "globular100",
    label: "Globular protein ~100 kDa",
    mwKDa: 100,
    suggestedFootprintNm: 5.4,
    note: "Equivalent compact-protein estimate.",
  },
  {
    id: "igg",
    label: "IgG-sized ligand",
    dimensionsNm: [14.5, 8.5, 4.0],
    suggestedFootprintNm: 11.1,
    note: "Included for convenience if the surface ligand is antibody-sized.",
  },
];

const PROBE_PRESETS = [
  {
    id: "igg",
    label: "IgG antibody",
    dimensionsNm: [14.5, 8.5, 4.0],
    suggestedFootprintNm: 10.2,
    note: "Effective lower-bound exclusion footprint for a full antibody before curvature and extra steric buffer are added.",
  },
  {
    id: "igg-pe",
    label: "IgG-PE / bright conjugate",
    dimensionsNm: [18.0, 12.0, 8.0],
    suggestedFootprintNm: 12.4,
    note: "Brighter conjugates often need a larger effective footprint because the fluorophore payload adds bulk.",
  },
  {
    id: "fab2",
    label: "F(ab')2 fragment",
    dimensionsNm: [9.0, 6.5, 4.0],
    suggestedFootprintNm: 7.1,
    note: "Intermediate between Fab and intact IgG.",
  },
  {
    id: "fab",
    label: "Fab fragment",
    dimensionsNm: [7.0, 4.0, 3.0],
    suggestedFootprintNm: 5.3,
    note: "Smaller than IgG and often useful as a steric control.",
  },
  {
    id: "nanobody",
    label: "Nanobody",
    dimensionsNm: [4.0, 2.5, 2.5],
    suggestedFootprintNm: 4.4,
    note: "Compact binder with a noticeably smaller exclusion footprint than IgG, but not point-like.",
  },
  {
    id: "aptamer",
    label: "Compact aptamer-like binder",
    suggestedFootprintNm: 2.5,
    note: "Very rough compact non-antibody binder estimate.",
  },
  {
    id: "lipid-dye",
    label: "Small membrane dye / tiny probe",
    suggestedFootprintNm: 1.0,
    note: "Useful for dense membrane-label scenarios.",
  },
];

const pdbState = {
  ligand: null,
  probe: null,
};

let updateTimer = null;
let lastModel = null;
let lastSweep = null;
let animationFrameId = null;
let mcRunToken = 0;
let mcRunning = false;
let mcPendingAutoRun = false;

function $(id) {
  return document.getElementById(id);
}

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function getSelectedModelMode() {
  return $("model-mode-toggle").checked ? "mc" : "preview";
}

function syncModelModeToggle() {
  const mcActive = getSelectedModelMode() === "mc";
  $("mode-chip-preview").classList.toggle("active", !mcActive);
  $("mode-chip-mc").classList.toggle("active", mcActive);
}

function mean(values) {
  return values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : 0;
}

function median(values) {
  if (!values.length) {
    return null;
  }
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0
    ? (sorted[middle - 1] + sorted[middle]) / 2
    : sorted[middle];
}

function formatNumber(value, decimals = 1) {
  if (!Number.isFinite(value)) {
    return "n/a";
  }
  return value.toLocaleString(undefined, {
    maximumFractionDigits: decimals,
    minimumFractionDigits: decimals,
  });
}

function formatCount(value) {
  if (!Number.isFinite(value)) {
    return "n/a";
  }
  return value.toLocaleString(undefined, {
    maximumFractionDigits: 0,
    minimumFractionDigits: 0,
  });
}

function formatRange(low, high, decimals = 0) {
  if (!Number.isFinite(low) || !Number.isFinite(high)) {
    return "n/a";
  }
  return `${formatNumber(low, decimals)}-${formatNumber(high, decimals)}`;
}

function formatCompactNumber(value, decimals = 1) {
  if (!Number.isFinite(value)) {
    return "n/a";
  }
  if (value !== 0 && (Math.abs(value) >= 1e5 || Math.abs(value) < 0.01)) {
    return value.toExponential(decimals);
  }
  return formatNumber(value, decimals);
}

function sphereAreaNm2(radiusNm) {
  return 4 * Math.PI * radiusNm * radiusNm;
}

function areaFromDiameterNm(diameterNm) {
  const radiusNm = diameterNm / 2;
  return Math.PI * radiusNm * radiusNm;
}

function equivalentSpacing(areaNm2, count) {
  if (!count || count <= 0) {
    return null;
  }
  return Math.sqrt((2 * areaNm2) / (Math.sqrt(3) * count));
}

function expectedCloseNeighborFraction(densityPerNm2, thresholdNm) {
  const lambda = densityPerNm2 * Math.PI * thresholdNm * thresholdNm;
  return 1 - Math.exp(-lambda);
}

function expectedNearestNeighborDistance(densityPerNm2) {
  if (!densityPerNm2 || densityPerNm2 <= 0) {
    return null;
  }
  return 1 / (2 * Math.sqrt(densityPerNm2));
}

function sampleWithoutReplacement(items, sampleCount) {
  if (sampleCount >= items.length) {
    return [...items];
  }
  const pool = [...items];
  for (let index = pool.length - 1; index > 0; index -= 1) {
    const swapIndex = Math.floor(Math.random() * (index + 1));
    [pool[index], pool[swapIndex]] = [pool[swapIndex], pool[index]];
  }
  return pool.slice(0, sampleCount);
}

function dot3(a, b) {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

function scale3(vector, factor) {
  return [vector[0] * factor, vector[1] * factor, vector[2] * factor];
}

function squaredDistance3(a, b) {
  return (
    (a[0] - b[0]) ** 2 +
    (a[1] - b[1]) ** 2 +
    (a[2] - b[2]) ** 2
  );
}

function randomPointOnAccessibleSurface(surfaceAccessibleFraction) {
  const zMin = 1 - 2 * surfaceAccessibleFraction;
  const z = zMin + Math.random() * (1 - zMin);
  const phi = Math.random() * Math.PI * 2;
  const radial = Math.sqrt(Math.max(0, 1 - z * z));
  return [radial * Math.cos(phi), radial * Math.sin(phi), z];
}

function randomPointOnAccessibleSubregion(
  surfaceAccessibleFraction,
  startAreaFraction,
  endAreaFraction
) {
  const clampedStart = clamp(startAreaFraction, 0, 1);
  const clampedEnd = clamp(endAreaFraction, clampedStart, 1);
  const zAccessibleMin = 1 - 2 * surfaceAccessibleFraction;
  const accessibleSpan = 1 - zAccessibleMin;
  const zMax = 1 - accessibleSpan * clampedStart;
  const zMin = 1 - accessibleSpan * clampedEnd;
  const z = zMin + Math.random() * (zMax - zMin);
  const phi = Math.random() * Math.PI * 2;
  const radial = Math.sqrt(Math.max(0, 1 - z * z));
  return [radial * Math.cos(phi), radial * Math.sin(phi), z];
}

function sliderToCount(value) {
  return Math.round(Math.pow(10, value / 20) - 1);
}

function countToSlider(count) {
  if (!count || count <= 0) {
    return 0;
  }
  return clamp(Math.log10(count + 1) * 20, 0, COUNT_SLIDER_MAX);
}

function scheduleUpdate() {
  window.clearTimeout(updateTimer);
  updateTimer = window.setTimeout(updateAll, 80);
}

function bindLinearInputs(rangeId, numberId) {
  const range = $(rangeId);
  const number = $(numberId);
  range.addEventListener("input", () => {
    number.value = range.value;
    scheduleUpdate();
  });
  number.addEventListener("input", () => {
    range.value = number.value;
    scheduleUpdate();
  });
}

function bindCountInputs(rangeId, numberId) {
  const range = $(rangeId);
  const number = $(numberId);
  range.addEventListener("input", () => {
    number.value = sliderToCount(parseInt(range.value, 10));
    scheduleUpdate();
  });
  number.addEventListener("input", () => {
    const value = clamp(parseInt(number.value || "0", 10), 0, 100000);
    number.value = value;
    range.value = countToSlider(value);
    scheduleUpdate();
  });
}

function updateLigandAbundanceUi() {
  const mode = $("ligand-abundance-mode").value;
  $("ligand-count-group").classList.toggle("hidden", mode !== "count");
  $("ligand-molpercent-group").classList.toggle("hidden", mode !== "molpercent");

  if (mode === "molpercent") {
    const vesicleDiameterNm = parseFloat($("vesicle-diameter-number").value);
    const surfaceAccessibleFraction = parseFloat($("surface-accessible-number").value) / 100;
    const molPercent = parseFloat($("ligand-mol-percent-number").value);
    const lipidAreaNm2 = parseFloat($("lipid-area-number").value);
    const outerSurfaceAreaNm2 = sphereAreaNm2(vesicleDiameterNm / 2);
    const outerLeafletLipids = lipidAreaNm2 > 0 ? outerSurfaceAreaNm2 / lipidAreaNm2 : 0;
    const totalTargetLipids = outerLeafletLipids * (molPercent / 100);
    const accessibleTargetLipids = totalTargetLipids * surfaceAccessibleFraction;
    $("ligand-abundance-summary").textContent =
      `Basic geometry estimate: about ${formatCount(outerLeafletLipids)} outer-leaflet lipids in total, ` +
      `${formatCount(totalTargetLipids)} target lipids on the full particle, and ` +
      `${formatCount(accessibleTargetLipids)} in the currently accessible surface patch.`;
  }
}

function populatePresetSelect(selectId, presets) {
  const select = $(selectId);
  presets.forEach((preset) => {
    const option = document.createElement("option");
    option.value = preset.id;
    option.textContent = preset.label;
    select.append(option);
  });
}

function globularDiameterFromMwKDa(mwKDa) {
  const massDa = mwKDa * 1000;
  const volumeNm3 = (massDa / (PROTEIN_DENSITY_G_PER_CM3 * AVOGADRO)) * 1e21;
  const radiusNm = Math.cbrt((3 * volumeNm3) / (4 * Math.PI));
  return 2 * radiusNm;
}

function equivalentFootprintFromDims(dimensionsNm) {
  const sorted = [...dimensionsNm].sort((a, b) => b - a);
  return Math.sqrt(sorted[0] * sorted[1]);
}

function parsePdb(text) {
  const coords = [];
  for (const line of text.split(/\r?\n/)) {
    if (!(line.startsWith("ATOM") || line.startsWith("HETATM"))) {
      continue;
    }
    const x = parseFloat(line.slice(30, 38));
    const y = parseFloat(line.slice(38, 46));
    const z = parseFloat(line.slice(46, 54));
    if ([x, y, z].every(Number.isFinite)) {
      coords.push([x, y, z]);
    }
  }

  if (!coords.length) {
    throw new Error("No ATOM/HETATM coordinates were found in this file.");
  }

  const xs = coords.map((coord) => coord[0]);
  const ys = coords.map((coord) => coord[1]);
  const zs = coords.map((coord) => coord[2]);
  const dimensionsNm = [
    (Math.max(...xs) - Math.min(...xs)) / 10,
    (Math.max(...ys) - Math.min(...ys)) / 10,
    (Math.max(...zs) - Math.min(...zs)) / 10,
  ].sort((a, b) => b - a);

  return {
    dimensionsNm,
    suggestedFootprintNm: equivalentFootprintFromDims(dimensionsNm),
    atomCount: coords.length,
  };
}

function getPreset(role, presetId) {
  const presets = role === "ligand" ? LIGAND_PRESETS : PROBE_PRESETS;
  return presets.find((preset) => preset.id === presetId);
}

function getSuggestedSize(role) {
  const mode = $(`${role}-mode`).value;

  if (mode === "manual") {
    return { available: false, summary: "Manual footprint currently active." };
  }

  if (mode === "preset") {
    const preset = getPreset(role, $(`${role}-preset`).value);
    if (!preset) {
      return { available: false, summary: "Choose a preset." };
    }
    const dimensionsText = preset.dimensionsNm
      ? `Dimensions ${preset.dimensionsNm.map((value) => `${formatNumber(value, 1)} nm`).join(" x ")}. `
      : "";
    return {
      available: true,
      suggestedFootprintNm: preset.suggestedFootprintNm,
      summary:
        `${dimensionsText}Suggested footprint ${formatNumber(preset.suggestedFootprintNm, 1)} nm. ${preset.note}`,
    };
  }

  if (mode === "mw") {
    const mwKDa = parseFloat($(`${role}-mw`).value);
    const multiplier = parseFloat($(`${role}-multiplier`).value);
    if (!Number.isFinite(mwKDa) || mwKDa <= 0) {
      return { available: false, summary: "Enter a molecular weight in kDa." };
    }
    const diameterNm = globularDiameterFromMwKDa(mwKDa);
    const footprintNm = diameterNm * multiplier;
    return {
      available: true,
      suggestedFootprintNm: footprintNm,
      summary:
        `Equivalent globular diameter ${formatNumber(diameterNm, 2)} nm. ` +
        `With multiplier ${formatNumber(multiplier, 2)}x, suggested footprint ${formatNumber(footprintNm, 2)} nm.`,
    };
  }

  if (mode === "pdb") {
    const result = pdbState[role];
    const multiplier = parseFloat($(`${role}-pdb-multiplier`).value);
    if (!result) {
      return { available: false, summary: "Upload a PDB-format file to estimate size." };
    }
    const footprintNm = result.suggestedFootprintNm * multiplier;
    return {
      available: true,
      suggestedFootprintNm: footprintNm,
      summary:
        `Bounding box ${result.dimensionsNm.map((value) => formatNumber(value, 2)).join(" x ")} nm. ` +
        `Footprint from the two largest spans: ${formatNumber(result.suggestedFootprintNm, 2)} nm. ` +
        `After multiplier ${formatNumber(multiplier, 2)}x: ${formatNumber(footprintNm, 2)} nm.`,
    };
  }

  return { available: false, summary: "No estimator active." };
}

function updateEstimatorUI(role) {
  const mode = $(`${role}-mode`).value;
  ["preset", "mw", "pdb"].forEach((group) => {
    $(`${role}-${group}-group`).classList.toggle("hidden", mode !== group);
  });

  const estimate = getSuggestedSize(role);
  $(`${role}-estimate-summary`).textContent = estimate.summary;
  $(`${role}-apply-estimate`).classList.toggle("hidden", !estimate.available);
}

function applySuggestedSize(role) {
  const estimate = getSuggestedSize(role);
  if (!estimate.available) {
    return;
  }
  const min = role === "ligand" ? 0.2 : 0.3;
  const max = role === "ligand" ? 40 : 50;
  const value = clamp(estimate.suggestedFootprintNm, min, max);
  $(`${role}-footprint`).value = value;
  $(`${role}-footprint-number`).value = value;
  scheduleUpdate();
}

function setupFileInput(role) {
  $(`${role}-pdb`).addEventListener("change", async (event) => {
    const [file] = event.target.files;
    if (!file) {
      pdbState[role] = null;
      scheduleUpdate();
      return;
    }

    try {
      pdbState[role] = parsePdb(await file.text());
    } catch (error) {
      pdbState[role] = null;
      $(`${role}-estimate-summary`).textContent = error.message;
      $(`${role}-apply-estimate`).classList.add("hidden");
    }
    scheduleUpdate();
  });
}

function readInputs() {
  return {
    mcRepeats: parseInt($("mc-repeats-number").value, 10),
    targetClass: $("target-class").value,
    distributionMode: $("distribution-mode").value,
    vesicleDiameterNm: parseFloat($("vesicle-diameter-number").value),
    surfaceAccessibleFraction: parseFloat($("surface-accessible-number").value) / 100,
    ligandAbundanceMode: $("ligand-abundance-mode").value,
    ligandCount: parseFloat($("ligand-count-number").value),
    ligandMolPercent: parseFloat($("ligand-mol-percent-number").value),
    lipidAreaNm2: parseFloat($("lipid-area-number").value),
    ligandAccessibleFraction: parseFloat($("ligand-accessible-number").value) / 100,
    ligandFootprintNm: parseFloat($("ligand-footprint-number").value),
    probeFootprintNm: parseFloat($("probe-footprint-number").value),
    stericBufferNm: parseFloat($("steric-buffer-number").value),
    fluorophoreOffsetNm: parseFloat($("fluorophore-offset-number").value),
    fluorophoresPerProbe: parseFloat($("fluorophores-per-probe-number").value),
    proximityThresholdNm: parseFloat($("proximity-threshold-number").value),
    bindingActiveFraction: parseFloat($("binding-active-fraction-number").value) / 100,
    particleConcentrationPerMl: parseFloat($("particle-concentration").value),
    probeConcentrationNm: parseFloat($("probe-concentration").value),
    probeAvailabilityFraction: parseFloat($("probe-availability-number").value) / 100,
  };
}

function classifyCrowding(accessibleLigands, bindingRetention, complexCoverage) {
  if (accessibleLigands <= 0) {
    return "low";
  }
  if (
    bindingRetention < 0.5 ||
    complexCoverage > LITERATURE_BENCHMARKS.crowdingCoverageSevere
  ) {
    return "severe";
  }
  if (
    bindingRetention < 0.75 ||
    complexCoverage > LITERATURE_BENCHMARKS.crowdingCoverageHigh
  ) {
    return "high";
  }
  if (
    bindingRetention < 0.9 ||
    complexCoverage > LITERATURE_BENCHMARKS.crowdingCoverageModerate
  ) {
    return "moderate";
  }
  return "low";
}

function classifyProximity(closeNeighborFraction, nearestNeighborNm, thresholdNm) {
  if (nearestNeighborNm === null) {
    return "none";
  }
  if (closeNeighborFraction > 0.25 || nearestNeighborNm < thresholdNm) {
    return "severe";
  }
  if (closeNeighborFraction > 0.1 || nearestNeighborNm < 1.5 * thresholdNm) {
    return "high";
  }
  if (closeNeighborFraction > 0.02 || nearestNeighborNm < 2.5 * thresholdNm) {
    return "moderate";
  }
  return "low";
}

function riskFromOrder(order) {
  return ORDER_TO_RISK[clamp(order, 0, ORDER_TO_RISK.length - 1)];
}

function classifyMembraneDyeRisk(isMembraneDyeLike, fluorophoreEquivalentMolPercent) {
  if (!isMembraneDyeLike || fluorophoreEquivalentMolPercent <= 0) {
    return "none";
  }
  if (
    fluorophoreEquivalentMolPercent >=
    LITERATURE_BENCHMARKS.membraneDyeQuenchingSevereMolPercent
  ) {
    return "severe";
  }
  if (
    fluorophoreEquivalentMolPercent >=
    LITERATURE_BENCHMARKS.membraneDyeQuenchingHighMolPercent
  ) {
    return "high";
  }
  if (
    fluorophoreEquivalentMolPercent >=
    LITERATURE_BENCHMARKS.membraneDyeQuenchingModerateMolPercent
  ) {
    return "moderate";
  }
  return "low";
}

function combineProximityRisk(geometryRisk, membraneDyeRisk, isMembraneDyeLike) {
  if (!isMembraneDyeLike || membraneDyeRisk === "none") {
    return geometryRisk;
  }

  const dyeOrder = RISK_ORDER[membraneDyeRisk];
  const geometryOrder = Math.max(0, RISK_ORDER[geometryRisk]);
  const blendedOrder = Math.max(dyeOrder, Math.min(geometryOrder, dyeOrder + 1));
  return riskFromOrder(blendedOrder);
}

function getTargetClassProfile(targetClass) {
  return TARGET_CLASS_PROFILES[targetClass] || TARGET_CLASS_PROFILES.protein;
}

function getDistributionProfile(distributionMode) {
  return DISTRIBUTION_PROFILES[distributionMode] || DISTRIBUTION_PROFILES.uniform;
}

function capacityFromArea(areaNm2, footprintNm) {
  if (!Number.isFinite(areaNm2) || areaNm2 <= 0 || !Number.isFinite(footprintNm) || footprintNm <= 0) {
    return 0;
  }
  return Math.floor((areaNm2 * HEX_PACKING_EFFICIENCY) / areaFromDiameterNm(footprintNm));
}

function curvatureMultiplierFor(inputs, baseFootprintNm) {
  const curvatureWindow = clamp((120 - inputs.vesicleDiameterNm) / 70, 0, 1);
  const sizeBoost = clamp(baseFootprintNm / 12, 0.35, 1.7);
  const classWeight = inputs.targetClass === "membraneDye"
    ? 0.18
    : inputs.targetClass === "glycolipid"
      ? 0.75
      : 1.0;
  return 1 + curvatureWindow * sizeBoost * 0.3 * classWeight;
}

function computeDistributedGeometry(accessibleLigands, accessibleSurfaceAreaNm2, footprintNm, distributionMode) {
  const profile = getDistributionProfile(distributionMode);
  const uniformCapacity = capacityFromArea(accessibleSurfaceAreaNm2, footprintNm);

  if (
    profile.clusterLigandFraction <= 0 ||
    profile.clusterAreaFraction <= 0 ||
    accessibleLigands <= 0
  ) {
    return {
      geometryCapacity: uniformCapacity,
      clusterPenaltyFactor: 1,
      clusterLigands: 0,
      backgroundLigands: accessibleLigands,
      clusterAreaNm2: 0,
      backgroundAreaNm2: accessibleSurfaceAreaNm2,
      clusterCapacity: 0,
      backgroundCapacity: uniformCapacity,
    };
  }

  const clusterLigands = accessibleLigands * profile.clusterLigandFraction;
  const backgroundLigands = Math.max(0, accessibleLigands - clusterLigands);
  const clusterAreaNm2 = accessibleSurfaceAreaNm2 * profile.clusterAreaFraction;
  const backgroundAreaNm2 = Math.max(0, accessibleSurfaceAreaNm2 - clusterAreaNm2);
  const clusterCapacity = capacityFromArea(clusterAreaNm2, footprintNm);
  const backgroundCapacity = capacityFromArea(backgroundAreaNm2, footprintNm);
  const geometryCapacity =
    Math.min(clusterLigands, clusterCapacity) +
    Math.min(backgroundLigands, backgroundCapacity);
  const denominator = Math.max(1, Math.min(accessibleLigands, uniformCapacity));

  return {
    geometryCapacity,
    clusterPenaltyFactor: geometryCapacity / denominator,
    clusterLigands,
    backgroundLigands,
    clusterAreaNm2,
    backgroundAreaNm2,
    clusterCapacity,
    backgroundCapacity,
  };
}

function classifyTargetAwareProximity(
  targetClass,
  bindableProbes,
  closeNeighborFraction,
  nearestNeighborNm,
  thresholdNm
) {
  if (nearestNeighborNm === null) {
    return "none";
  }

  if (targetClass === "protein") {
    if (nearestNeighborNm < 0.9 * thresholdNm) {
      return "severe";
    }
    if (
      bindableProbes >= 140 &&
      (closeNeighborFraction > 0.22 || nearestNeighborNm < 1.15 * thresholdNm)
    ) {
      return "high";
    }
    if (
      bindableProbes >= 90 &&
      (closeNeighborFraction > 0.12 || nearestNeighborNm < 1.6 * thresholdNm)
    ) {
      return "moderate";
    }
    return "low";
  }

  if (targetClass === "glycolipid") {
    if (closeNeighborFraction > 0.25 || nearestNeighborNm < thresholdNm) {
      return "severe";
    }
    if (closeNeighborFraction > 0.12 || nearestNeighborNm < 1.4 * thresholdNm) {
      return "high";
    }
    if (closeNeighborFraction > 0.04 || nearestNeighborNm < 2.1 * thresholdNm) {
      return "moderate";
    }
    return "low";
  }

  return classifyProximity(closeNeighborFraction, nearestNeighborNm, thresholdNm);
}

function computeSharedGeometry(inputs) {
  const vesicleRadiusNm = inputs.vesicleDiameterNm / 2;
  const outerSurfaceAreaNm2 = sphereAreaNm2(vesicleRadiusNm);
  const accessibleSurfaceAreaNm2 = sphereAreaNm2(vesicleRadiusNm) * inputs.surfaceAccessibleFraction;
  const outerLeafletLipidCount = inputs.lipidAreaNm2 > 0
    ? outerSurfaceAreaNm2 / inputs.lipidAreaNm2
    : 0;
  const derivedLigandCount = inputs.ligandAbundanceMode === "molpercent"
    ? outerLeafletLipidCount * (inputs.ligandMolPercent / 100) * inputs.surfaceAccessibleFraction
    : inputs.ligandCount;
  const accessibilityAdjustedLigands = derivedLigandCount * inputs.ligandAccessibleFraction;
  const accessibleLigands = accessibilityAdjustedLigands * inputs.bindingActiveFraction;
  const rawProbesAvailablePerParticle =
    inputs.particleConcentrationPerMl > 0
      ? (inputs.probeConcentrationNm * AVOGADRO * 1e-12) / inputs.particleConcentrationPerMl
      : null;
  const probesAvailablePerParticle = rawProbesAvailablePerParticle === null
    ? null
    : rawProbesAvailablePerParticle * inputs.probeAvailabilityFraction;
  const baseComplexFootprintNm =
    Math.max(inputs.ligandFootprintNm, inputs.probeFootprintNm) + inputs.stericBufferNm;
  const curvatureMultiplier = curvatureMultiplierFor(inputs, baseComplexFootprintNm);
  const complexFootprintNm = baseComplexFootprintNm * curvatureMultiplier;
  const ligandCapacityAnalytical = capacityFromArea(accessibleSurfaceAreaNm2, inputs.ligandFootprintNm);
  const distributionGeometry = computeDistributedGeometry(
    accessibleLigands,
    accessibleSurfaceAreaNm2,
    complexFootprintNm,
    inputs.distributionMode
  );
  const complexCapacityAnalytical = distributionGeometry.geometryCapacity;

  return {
    ...inputs,
    vesicleRadiusNm,
    outerSurfaceAreaNm2,
    outerLeafletLipidCount,
    derivedLigandCount,
    accessibilityAdjustedLigands,
    accessibleSurfaceAreaNm2,
    accessibleLigands,
    rawProbesAvailablePerParticle,
    probesAvailablePerParticle,
    baseComplexFootprintNm,
    curvatureMultiplier,
    complexFootprintNm,
    ligandCapacityAnalytical,
    complexCapacityAnalytical,
    distributionGeometry,
    targetClassProfile: getTargetClassProfile(inputs.targetClass),
    distributionProfile: getDistributionProfile(inputs.distributionMode),
  };
}

function ligandAreaForCoverage(shared) {
  return shared.ligandAbundanceMode === "molpercent"
    ? shared.lipidAreaNm2
    : areaFromDiameterNm(shared.ligandFootprintNm);
}

function determineLikelyLimiter(accessibleLigands, geometryCeiling, probesAvailablePerParticle) {
  if (accessibleLigands <= 0) {
    return {
      label: "No accessible ligand",
      detail: "The assay is effectively target-limited because no accessible ligand is currently available for binding.",
    };
  }

  const ceilings = [
    { key: "ligand", value: accessibleLigands },
    { key: "packaging", value: geometryCeiling },
  ];

  if (probesAvailablePerParticle !== null) {
    ceilings.push({ key: "probe", value: probesAvailablePerParticle });
  }

  ceilings.sort((a, b) => a.value - b.value);
  const first = ceilings[0];
  const second = ceilings[1];
  const mixed = second && first.value > 0 && second.value / first.value < 1.15;

  if (mixed) {
    return {
      label: "Mixed limitation",
      detail: "Two ceilings are within about 15% of each other, so the assay is likely constrained by more than one factor at once.",
    };
  }

  if (first.key === "probe") {
    return {
      label: "Probe amount",
      detail: "The bulk concentration ratio provides fewer probe molecules per particle than the geometric surface can accommodate.",
    };
  }

  if (first.key === "packaging") {
    return {
      label: "Surface packaging",
      detail: "The vesicle surface runs out of physical room for bound complexes before ligand supply or bulk probe amount is exhausted.",
    };
  }

  return {
    label: "Ligand abundance / accessibility",
    detail: "The target itself is the smallest ceiling, so biology or masking appears to limit occupancy before probe supply or surface packing does.",
  };
}

function buildAnalyticVisualization(model) {
  const sampleLigands = Math.min(
    480,
    Math.max(40, Math.round(Math.min(model.accessibleLigands || 0, 480)))
  );
  const ligandPoints = [];
  const placementRegions = buildPlacementRegions(model, sampleLigands);
  placementRegions.forEach((region) => {
    for (let index = 0; index < region.count; index += 1) {
      ligandPoints.push(
        randomPointOnAccessibleSubregion(
          model.surfaceAccessibleFraction,
          region.startAreaFraction,
          region.endAreaFraction
        )
      );
    }
  });
  while (ligandPoints.length < sampleLigands) {
    ligandPoints.push(randomPointOnAccessibleSurface(model.surfaceAccessibleFraction));
  }

  const acceptedDisplayCount = Math.min(
    ligandPoints.length,
    Math.round(ligandPoints.length * (model.bindingRetention || 0))
  );
  const acceptedPoints = ligandPoints.slice(0, acceptedDisplayCount);

  return {
    ligandPoints,
    acceptedPoints,
    note:
      `Preview shows a sampled visual subset of ${formatCount(model.accessibleLigands)} accessible ligands. ` +
      `The accepted fraction reflects the fast estimate rather than a discrete Monte Carlo packing run.`,
  };
}

function evaluateLiteratureBenchmarks(model) {
  const referenceAreaNm2 = sphereAreaNm2(
    LITERATURE_BENCHMARKS.plasmaEvReferenceDiameterNm / 2
  );
  const areaScale = referenceAreaNm2 > 0 ? model.outerSurfaceAreaNm2 / referenceAreaNm2 : 1;
  const scaledLow =
    LITERATURE_BENCHMARKS.plasmaEvDetectedTetraspaninLow * areaScale;
  const scaledHigh =
    LITERATURE_BENCHMARKS.plasmaEvDetectedTetraspaninHigh * areaScale;

  let coverageHeadline = "Below common crowding onset";
  let coverageState = "low";
  if (model.complexCoverage >= LITERATURE_BENCHMARKS.crowdingCoverageSevere) {
    coverageHeadline = "Strongly crowded surface";
    coverageState = "severe";
  } else if (model.complexCoverage >= LITERATURE_BENCHMARKS.crowdingCoverageHigh) {
    coverageHeadline = "Within a strong crowding regime";
    coverageState = "high";
  } else if (
    model.complexCoverage >= LITERATURE_BENCHMARKS.crowdingCoverageModerate
  ) {
    coverageHeadline = "Within a measurable crowding regime";
    coverageState = "moderate";
  }

  const coverageDetail =
    `Current bound-complex coverage is ${formatNumber(model.complexCoverage * 100, 1)}%. ` +
    `Model-membrane studies do not give one universal cutoff, but crowding effects rise with coverage: membrane mobility changes measurably as coverage increases, crowding-driven membrane bending has been reported above about 20% coverage, and around 30% approaches a high-crowding regime in model membranes.`;

  let tetraspaninHeadline = "Near reported plasma-EV range";
  let tetraspaninState = "low";
  if (model.targetClass !== "protein") {
    tetraspaninHeadline = "Protein-only context tile";
    tetraspaninState = "muted";
  } else if (model.derivedLigandCount < scaledLow * 0.7) {
    tetraspaninHeadline = "Sparser than common plasma-EV counts";
    tetraspaninState = "moderate";
  } else if (model.derivedLigandCount > scaledHigh * 1.6) {
    tetraspaninHeadline = "Richer than common plasma-EV counts";
    tetraspaninState = "high";
  }

  const tetraspaninDetail =
    model.targetClass !== "protein"
      ? "This tile is mainly relevant for protein-target immunophenotyping. For glycolipids or membrane dyes, ligand copy numbers can be much higher and the tetraspanin anchor is not the right comparison."
      : `Area-scaled from ~${LITERATURE_BENCHMARKS.plasmaEvDetectedTetraspaninLow}-${LITERATURE_BENCHMARKS.plasmaEvDetectedTetraspaninHigh} detected tetraspanins on ~${LITERATURE_BENCHMARKS.plasmaEvReferenceDiameterNm} nm plasma EVs, a particle this size would loosely map to about ${formatRange(scaledLow, scaledHigh, 0)} molecules. The current ligand setting is ${formatNumber(model.derivedLigandCount, 0)} per particle before accessibility is applied.`;

  let dyeHeadline = "Use spacing more than mol%";
  let dyeState = "muted";
  let dyeDetail =
    `The strongest membrane-dye quenching benchmark comes from membrane-linked fluorophores. With the current bulky probe geometry, nearest-neighbor spacing is usually the safer guide than leaflet mol%.`;

  if (model.isMembraneDyeLike) {
    dyeHeadline = "Below reported dye-quenching band";
    dyeState = "low";
    if (
      model.fluorophoreEquivalentMolPercent >=
      LITERATURE_BENCHMARKS.membraneDyeQuenchingSevereMolPercent
    ) {
      dyeHeadline = "Above strong dye-quenching regime";
      dyeState = "severe";
    } else if (
      model.fluorophoreEquivalentMolPercent >=
      LITERATURE_BENCHMARKS.membraneDyeQuenchingHighMolPercent
    ) {
      dyeHeadline = "Inside reported dye-quenching band";
      dyeState = "high";
    } else if (
      model.fluorophoreEquivalentMolPercent >=
      LITERATURE_BENCHMARKS.membraneDyeQuenchingModerateMolPercent
    ) {
      dyeHeadline = "Approaching dye-quenching onset";
      dyeState = "moderate";
    }

    dyeDetail =
      `If treated as a membrane-dye-like label, the current bound fluorophore load corresponds to about ${formatNumber(model.fluorophoreEquivalentMolPercent, 2)} mol% of the outer leaflet. Membrane-linked Texas Red showed strong self-quenching in the published ~2-7 mol% range.`;
  }

  return {
    coverage: {
      state: coverageState,
      headline: coverageHeadline,
      detail: coverageDetail,
    },
    tetraspanin: {
      state: tetraspaninState,
      headline: tetraspaninHeadline,
      detail: tetraspaninDetail,
    },
    dye: {
      state: dyeState,
      headline: dyeHeadline,
      detail: dyeDetail,
    },
  };
}

function enrichModelWithBenchmarks(model) {
  const boundAnchorMolPercent =
    model.outerLeafletLipidCount > 0
      ? (model.bindableProbes / model.outerLeafletLipidCount) * 100
      : 0;
  const fluorophoreEquivalentMolPercent =
    model.outerLeafletLipidCount > 0
      ? (model.fluorophoreCount / model.outerLeafletLipidCount) * 100
      : 0;
  const isMembraneDyeLike = model.targetClass === "membraneDye";
  const membraneDyeRisk = classifyMembraneDyeRisk(
    isMembraneDyeLike,
    fluorophoreEquivalentMolPercent
  );
  const effectiveProximityRisk = combineProximityRisk(
    model.proximityRisk,
    membraneDyeRisk,
    isMembraneDyeLike
  );
  const enriched = {
    ...model,
    boundAnchorMolPercent,
    fluorophoreEquivalentMolPercent,
    isMembraneDyeLike,
    membraneDyeRisk,
    proximityRisk: effectiveProximityRisk,
  };

  return {
    ...enriched,
    benchmarks: evaluateLiteratureBenchmarks(enriched),
  };
}

function computeAnalyticModel(inputs) {
  const shared = computeSharedGeometry(inputs);
  const geometryCeiling = Math.min(shared.accessibleLigands, shared.complexCapacityAnalytical);
  const finalBoundProbes = shared.probesAvailablePerParticle === null
    ? geometryCeiling
    : Math.min(geometryCeiling, shared.probesAvailablePerParticle);
  const geometryBindingRetention = shared.accessibleLigands ? geometryCeiling / shared.accessibleLigands : 0;
  const bindingRetention = shared.accessibleLigands ? finalBoundProbes / shared.accessibleLigands : 0;
  const ligandCoverageAreaNm2 = ligandAreaForCoverage(shared);
  const ligandCoverage = shared.accessibleLigands
    ? (shared.accessibleLigands * ligandCoverageAreaNm2) / shared.accessibleSurfaceAreaNm2
    : 0;
  const geometryComplexCoverage = geometryCeiling
    ? (geometryCeiling * areaFromDiameterNm(shared.complexFootprintNm)) / shared.accessibleSurfaceAreaNm2
    : 0;
  const complexCoverage = finalBoundProbes
    ? (finalBoundProbes * areaFromDiameterNm(shared.complexFootprintNm)) / shared.accessibleSurfaceAreaNm2
    : 0;
  const fluorophoreCount = finalBoundProbes * shared.fluorophoresPerProbe;
  const fluorophoreShellAreaNm2 = sphereAreaNm2(shared.vesicleRadiusNm + shared.fluorophoreOffsetNm);
  const fluorophoreDensity = fluorophoreCount ? fluorophoreCount / fluorophoreShellAreaNm2 : 0;
  const closeNeighborFraction = expectedCloseNeighborFraction(
    fluorophoreDensity,
    shared.proximityThresholdNm
  );
  const nearestNeighborNm = expectedNearestNeighborDistance(fluorophoreDensity);
  const proximityRisk = classifyTargetAwareProximity(
    shared.targetClass,
    finalBoundProbes,
    closeNeighborFraction,
    nearestNeighborNm,
    shared.proximityThresholdNm
  );

  return enrichModelWithBenchmarks({
    ...shared,
    geometryCeiling,
    bindableProbes: finalBoundProbes,
    bindingRetention,
    geometryBindingRetention,
    ligandCoverage,
    complexCoverage,
    geometryComplexCoverage,
    fluorophoreCount,
    fluorophoreShellAreaNm2,
    fluorophoreDensity,
    closeNeighborFraction,
    nearestNeighborNm,
    crowdingRisk: classifyCrowding(shared.accessibleLigands, geometryBindingRetention, geometryComplexCoverage),
    proximityRisk,
    ligandSpacingNm: equivalentSpacing(shared.accessibleSurfaceAreaNm2, shared.accessibleLigands),
    fluorophoreSpacingNm: nearestNeighborNm,
    limiter: determineLikelyLimiter(shared.accessibleLigands, geometryCeiling, shared.probesAvailablePerParticle),
    visualization: buildAnalyticVisualization({
      ...shared,
      bindingRetention,
      accessibleLigands: shared.accessibleLigands,
    }),
    modelExplanation:
      "Fast preview uses surface area, effective footprints, fluorophore shell density, stoichiometry ceilings, and the empirical benchmark layer. Run Monte Carlo to refine the current scenario with discrete random-on-sphere packing.",
    modelSource: "preview",
  });
}

function buildEmptyMonteCarloModel(shared, explanation) {
  const fluorophoreShellAreaNm2 = sphereAreaNm2(shared.vesicleRadiusNm + shared.fluorophoreOffsetNm);
  return enrichModelWithBenchmarks({
    ...shared,
    geometryCeiling: 0,
    bindableProbes: 0,
    bindingRetention: 0,
    geometryBindingRetention: 0,
    ligandCoverage: 0,
    complexCoverage: 0,
    geometryComplexCoverage: 0,
    fluorophoreCount: 0,
    fluorophoreShellAreaNm2,
    fluorophoreDensity: 0,
    closeNeighborFraction: 0,
    nearestNeighborNm: null,
    crowdingRisk: classifyCrowding(shared.accessibleLigands, 0, 0),
    proximityRisk: classifyProximity(0, null, shared.proximityThresholdNm),
    ligandSpacingNm: equivalentSpacing(shared.accessibleSurfaceAreaNm2, shared.accessibleLigands),
    fluorophoreSpacingNm: null,
    limiter: determineLikelyLimiter(shared.accessibleLigands, 0, shared.probesAvailablePerParticle),
    visualization: {
      ligandPoints: [],
      acceptedPoints: [],
      note: "No accessible ligands are present in the current scenario, so the vesicle surface remains visually empty.",
    },
    modelExplanation: explanation,
    modelSource: "montecarlo",
  });
}

function summarizeMonteCarloSamples(
  shared,
  boundSamples,
  finalBoundSamples,
  closeSamples,
  nearestSamples,
  visualization,
  denseApproximation,
  modeDescription
) {
  const geometryCeiling = mean(boundSamples);
  const bindableProbes = mean(finalBoundSamples);
  const geometryBindingRetention = shared.accessibleLigands ? geometryCeiling / shared.accessibleLigands : 0;
  const bindingRetention = shared.accessibleLigands ? bindableProbes / shared.accessibleLigands : 0;
  const ligandCoverageAreaNm2 = ligandAreaForCoverage(shared);
  const ligandCoverage = shared.accessibleLigands
    ? (shared.accessibleLigands * ligandCoverageAreaNm2) / shared.accessibleSurfaceAreaNm2
    : 0;
  const geometryComplexCoverage = geometryCeiling
    ? (geometryCeiling * areaFromDiameterNm(shared.complexFootprintNm)) / shared.accessibleSurfaceAreaNm2
    : 0;
  const complexCoverage = bindableProbes
    ? (bindableProbes * areaFromDiameterNm(shared.complexFootprintNm)) / shared.accessibleSurfaceAreaNm2
    : 0;
  const fluorophoreCount = bindableProbes * shared.fluorophoresPerProbe;
  const fluorophoreShellAreaNm2 = sphereAreaNm2(shared.vesicleRadiusNm + shared.fluorophoreOffsetNm);
  const fluorophoreDensity = fluorophoreCount ? fluorophoreCount / fluorophoreShellAreaNm2 : 0;
  const densityCloseEstimate = expectedCloseNeighborFraction(
    fluorophoreDensity,
    shared.proximityThresholdNm
  );
  const monteCarloClose = mean(closeSamples);
  const closeNeighborFraction = shared.fluorophoresPerProbe > 1
    ? Math.max(densityCloseEstimate, monteCarloClose)
    : monteCarloClose;
  const nearestNeighborNm = nearestSamples.length
    ? median(nearestSamples)
    : expectedNearestNeighborDistance(fluorophoreDensity);
  const proximityRisk = classifyTargetAwareProximity(
    shared.targetClass,
    bindableProbes,
    closeNeighborFraction,
    nearestNeighborNm,
    shared.proximityThresholdNm
  );

  return enrichModelWithBenchmarks({
    ...shared,
    geometryCeiling,
    bindableProbes,
    bindingRetention,
    geometryBindingRetention,
    ligandCoverage,
    complexCoverage,
    geometryComplexCoverage,
    fluorophoreCount,
    fluorophoreShellAreaNm2,
    fluorophoreDensity,
    closeNeighborFraction,
    nearestNeighborNm,
    crowdingRisk: classifyCrowding(shared.accessibleLigands, geometryBindingRetention, geometryComplexCoverage),
    proximityRisk,
    ligandSpacingNm: equivalentSpacing(shared.accessibleSurfaceAreaNm2, shared.accessibleLigands),
    fluorophoreSpacingNm: nearestNeighborNm,
    limiter: determineLikelyLimiter(shared.accessibleLigands, geometryCeiling, shared.probesAvailablePerParticle),
    visualization,
    modelExplanation:
      `${modeDescription} ${denseApproximation ? "For lipid-like dense surfaces, this becomes a surface-saturation approximation rather than a molecule-by-molecule census." : ""}`,
    modelSource: "montecarlo",
  });
}

function exactNearestNeighborStats(points, fluorophoreRadiusNm, thresholdNm) {
  if (points.length < 2) {
    return { closeFraction: 0, medianNearestNeighborNm: null };
  }

  const positions = points.map((point) => scale3(point, fluorophoreRadiusNm));
  const thresholdSq = thresholdNm * thresholdNm;
  const nearest = [];
  let closeCount = 0;

  for (let index = 0; index < positions.length; index += 1) {
    let minSq = Infinity;
    for (let other = 0; other < positions.length; other += 1) {
      if (index === other) {
        continue;
      }
      const distSq = squaredDistance3(positions[index], positions[other]);
      if (distSq < minSq) {
        minSq = distSq;
      }
    }
    const distance = Math.sqrt(minSq);
    nearest.push(distance);
    if (minSq < thresholdSq) {
      closeCount += 1;
    }
  }

  return {
    closeFraction: closeCount / positions.length,
    medianNearestNeighborNm: median(nearest),
  };
}

function buildPlacementRegions(shared, accessibleLigandsCount) {
  const profile = shared.distributionProfile;
  if (profile.clusterLigandFraction <= 0 || profile.clusterAreaFraction <= 0) {
    return [
      {
        count: accessibleLigandsCount,
        startAreaFraction: 0,
        endAreaFraction: 1,
        capacity: shared.complexCapacityAnalytical,
      },
    ];
  }

  const clusterCount = Math.round(accessibleLigandsCount * profile.clusterLigandFraction);
  const backgroundCount = Math.max(0, accessibleLigandsCount - clusterCount);
  return [
    {
      count: clusterCount,
      startAreaFraction: 0,
      endAreaFraction: profile.clusterAreaFraction,
      capacity: shared.distributionGeometry.clusterCapacity,
    },
    {
      count: backgroundCount,
      startAreaFraction: profile.clusterAreaFraction,
      endAreaFraction: 1,
      capacity: shared.distributionGeometry.backgroundCapacity,
    },
  ].filter((region) => region.count > 0 && region.endAreaFraction > region.startAreaFraction);
}

function runMonteCarloOnce(shared) {
  const accessibleLigandsCount = Math.max(0, Math.round(shared.accessibleLigands));
  const ligandPoints = [];
  const acceptedPoints = [];
  const placementRegions = buildPlacementRegions(shared, accessibleLigandsCount);

  if (!accessibleLigandsCount) {
    return {
      boundCount: 0,
      closeFraction: 0,
      medianNearestNeighborNm: null,
      ligandPoints,
      acceptedPoints,
      modeDescription: "No accessible ligands in the current scenario.",
      denseApproximation: false,
    };
  }

  const exclusionCosine = Math.cos(shared.complexFootprintNm / shared.vesicleRadiusNm);
  const denseApproximation =
    accessibleLigandsCount > 12000 || accessibleLigandsCount > shared.complexCapacityAnalytical * 6;

  if (!denseApproximation) {
    for (const region of placementRegions) {
      for (let attempt = 0; attempt < region.count; attempt += 1) {
        const point = randomPointOnAccessibleSubregion(
          shared.surfaceAccessibleFraction,
          region.startAreaFraction,
          region.endAreaFraction
        );
        if (ligandPoints.length < 700) {
          ligandPoints.push(point);
        }

        let blocked = false;
        for (const accepted of acceptedPoints) {
          if (dot3(point, accepted) > exclusionCosine) {
            blocked = true;
            break;
          }
        }
        if (!blocked) {
          acceptedPoints.push(point);
        }
      }
    }
  } else {
    for (const region of placementRegions) {
      const maxAttempts = Math.max(2200, Math.ceil(Math.max(10, region.capacity) * 110));
      let stagnantAttempts = 0;
      for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
        const point = randomPointOnAccessibleSubregion(
          shared.surfaceAccessibleFraction,
          region.startAreaFraction,
          region.endAreaFraction
        );
        if (ligandPoints.length < 700) {
          ligandPoints.push(point);
        }

        let blocked = false;
        for (const accepted of acceptedPoints) {
          if (dot3(point, accepted) > exclusionCosine) {
            blocked = true;
            break;
          }
        }

        if (!blocked) {
          acceptedPoints.push(point);
          stagnantAttempts = 0;
        } else {
          stagnantAttempts += 1;
        }

        if (stagnantAttempts > Math.max(900, Math.max(10, region.capacity) * 14)) {
          break;
        }
      }
    }
  }

  const boundCount = Math.min(accessibleLigandsCount, acceptedPoints.length);
  const fluorophoreRadiusNm = shared.vesicleRadiusNm + shared.fluorophoreOffsetNm;
  const exactStats = acceptedPoints.length <= 600
    ? exactNearestNeighborStats(acceptedPoints, fluorophoreRadiusNm, shared.proximityThresholdNm)
    : {
        closeFraction: expectedCloseNeighborFraction(
          acceptedPoints.length / sphereAreaNm2(fluorophoreRadiusNm),
          shared.proximityThresholdNm
        ),
        medianNearestNeighborNm: expectedNearestNeighborDistance(
          acceptedPoints.length / sphereAreaNm2(fluorophoreRadiusNm)
        ),
      };

  return {
    boundCount,
    closeFraction: exactStats.closeFraction,
    medianNearestNeighborNm: exactStats.medianNearestNeighborNm,
    ligandPoints,
    acceptedPoints,
    denseApproximation,
    modeDescription: denseApproximation
      ? `Dense-surface Monte Carlo shortcut: the browser samples saturation rather than enumerating every single ligand.${shared.distributionMode === "uniform" ? "" : " The ligand pool is still partitioned into clustered and background surface regions."}`
      : `Discrete Monte Carlo: ligands are placed individually on the spherical EV and probes bind only if their exclusion footprints do not overlap.${shared.distributionMode === "uniform" ? "" : " The ligand pool is partitioned into clustered and background surface regions before packing is evaluated."}`,
  };
}

function computeMonteCarloModel(inputs) {
  const shared = computeSharedGeometry(inputs);
  const repeats = clamp(shared.mcRepeats, 5, 60);

  if (shared.accessibleLigands <= 0) {
    return buildEmptyMonteCarloModel(
      shared,
      "Monte Carlo found no accessible ligands in the current scenario, so the result is trivially empty."
    );
  }

  const boundSamples = [];
  const finalBoundSamples = [];
  const closeSamples = [];
  const nearestSamples = [];
  let visualization = null;
  let denseApproximation = false;
  let modeDescription = "";

  for (let repeat = 0; repeat < repeats; repeat += 1) {
    const result = runMonteCarloOnce(shared);
    const finalBound = shared.probesAvailablePerParticle === null
      ? result.boundCount
      : Math.min(result.boundCount, shared.probesAvailablePerParticle);
    const sampledBoundCount = Math.min(result.acceptedPoints.length, Math.max(0, Math.round(finalBound)));
    const occupiedPoints = sampledBoundCount < result.acceptedPoints.length
      ? sampleWithoutReplacement(result.acceptedPoints, sampledBoundCount)
      : result.acceptedPoints;
    const fluorophoreRadiusNm = shared.vesicleRadiusNm + shared.fluorophoreOffsetNm;
    const occupiedStats = occupiedPoints.length <= 600
      ? exactNearestNeighborStats(occupiedPoints, fluorophoreRadiusNm, shared.proximityThresholdNm)
      : {
          closeFraction: expectedCloseNeighborFraction(
            occupiedPoints.length / sphereAreaNm2(fluorophoreRadiusNm),
            shared.proximityThresholdNm
          ),
          medianNearestNeighborNm: expectedNearestNeighborDistance(
            occupiedPoints.length / sphereAreaNm2(fluorophoreRadiusNm)
          ),
        };

    boundSamples.push(result.boundCount);
    finalBoundSamples.push(finalBound);
    closeSamples.push(occupiedStats.closeFraction);
    if (occupiedStats.medianNearestNeighborNm !== null) {
      nearestSamples.push(occupiedStats.medianNearestNeighborNm);
    }
    if (!visualization) {
      visualization = {
        ligandPoints: result.ligandPoints.slice(0, 420),
        acceptedPoints: occupiedPoints.slice(0, 220),
        note:
          `Visualization shows a sampled repeat. ${result.modeDescription}`,
      };
    }
    denseApproximation = denseApproximation || result.denseApproximation;
    modeDescription = result.modeDescription;
  }

  return summarizeMonteCarloSamples(
    shared,
    boundSamples,
    finalBoundSamples,
    closeSamples,
    nearestSamples,
    visualization,
    denseApproximation,
    modeDescription
  );
}

async function computeMonteCarloModelAsync(inputs, onProgress = () => {}) {
  const shared = computeSharedGeometry(inputs);
  const repeats = clamp(shared.mcRepeats, 5, 60);

  if (shared.accessibleLigands <= 0) {
    onProgress(1);
    return buildEmptyMonteCarloModel(
      shared,
      "Monte Carlo found no accessible ligands in the current scenario, so the result is trivially empty."
    );
  }

  const boundSamples = [];
  const finalBoundSamples = [];
  const closeSamples = [];
  const nearestSamples = [];
  let visualization = null;
  let denseApproximation = false;
  let modeDescription = "";

  for (let repeat = 0; repeat < repeats; repeat += 1) {
    const result = runMonteCarloOnce(shared);
    const finalBound = shared.probesAvailablePerParticle === null
      ? result.boundCount
      : Math.min(result.boundCount, shared.probesAvailablePerParticle);
    const sampledBoundCount = Math.min(result.acceptedPoints.length, Math.max(0, Math.round(finalBound)));
    const occupiedPoints = sampledBoundCount < result.acceptedPoints.length
      ? sampleWithoutReplacement(result.acceptedPoints, sampledBoundCount)
      : result.acceptedPoints;
    const fluorophoreRadiusNm = shared.vesicleRadiusNm + shared.fluorophoreOffsetNm;
    const occupiedStats = occupiedPoints.length <= 600
      ? exactNearestNeighborStats(occupiedPoints, fluorophoreRadiusNm, shared.proximityThresholdNm)
      : {
          closeFraction: expectedCloseNeighborFraction(
            occupiedPoints.length / sphereAreaNm2(fluorophoreRadiusNm),
            shared.proximityThresholdNm
          ),
          medianNearestNeighborNm: expectedNearestNeighborDistance(
            occupiedPoints.length / sphereAreaNm2(fluorophoreRadiusNm)
          ),
        };

    boundSamples.push(result.boundCount);
    finalBoundSamples.push(finalBound);
    closeSamples.push(occupiedStats.closeFraction);
    if (occupiedStats.medianNearestNeighborNm !== null) {
      nearestSamples.push(occupiedStats.medianNearestNeighborNm);
    }
    if (!visualization) {
      visualization = {
        ligandPoints: result.ligandPoints.slice(0, 420),
        acceptedPoints: occupiedPoints.slice(0, 220),
        note: `Visualization shows a sampled repeat. ${result.modeDescription}`,
      };
    }
    denseApproximation = denseApproximation || result.denseApproximation;
    modeDescription = result.modeDescription;
    onProgress((repeat + 1) / repeats);
    if (repeat < repeats - 1 && ((repeat + 1) % 2 === 0 || repeat === 0)) {
      await new Promise((resolve) => window.setTimeout(resolve, 0));
    }
  }

  return summarizeMonteCarloSamples(
    shared,
    boundSamples,
    finalBoundSamples,
    closeSamples,
    nearestSamples,
    visualization,
    denseApproximation,
    modeDescription
  );
}

function computeModel() {
  return computeAnalyticModel(readInputs());
}

function getSweepDescriptor(inputs, sweepId) {
  switch (sweepId) {
    case "probeConcentrationNm":
      return {
        id: sweepId,
        label: "Probe concentration",
        units: "nM",
        scale: "log",
        currentValue: inputs.probeConcentrationNm,
        range: () => {
          const current = inputs.probeConcentrationNm > 0 ? inputs.probeConcentrationNm : 100;
          return {
            min: Math.max(0.01, current / 100),
            max: Math.max(1, current * 100),
          };
        },
        setValue: (baseInputs, value) => ({ ...baseInputs, probeConcentrationNm: value }),
      };
    case "particleConcentrationPerMl":
      return {
        id: sweepId,
        label: "Particle concentration",
        units: "particles/mL",
        scale: "log",
        currentValue: inputs.particleConcentrationPerMl,
        range: () => {
          const current = inputs.particleConcentrationPerMl > 0 ? inputs.particleConcentrationPerMl : 1e10;
          return {
            min: Math.max(1e6, current / 100),
            max: Math.max(1e8, current * 100),
          };
        },
        setValue: (baseInputs, value) => ({ ...baseInputs, particleConcentrationPerMl: value }),
      };
    case "vesicleDiameterNm":
      return {
        id: sweepId,
        label: "Particle diameter",
        units: "nm",
        scale: "linear",
        currentValue: inputs.vesicleDiameterNm,
        range: () => ({ min: 20, max: 500 }),
        setValue: (baseInputs, value) => ({ ...baseInputs, vesicleDiameterNm: value }),
      };
    case "ligandAbundance":
      return inputs.ligandAbundanceMode === "molpercent"
        ? {
            id: sweepId,
            label: "Target lipid fraction",
            units: "mol%",
            scale: "linear",
            currentValue: inputs.ligandMolPercent,
            range: () => ({ min: 0, max: 100 }),
            setValue: (baseInputs, value) => ({ ...baseInputs, ligandMolPercent: value }),
          }
        : {
            id: sweepId,
            label: "Ligands per particle",
            units: "count",
            scale: "log",
            currentValue: inputs.ligandCount,
            range: () => {
              const current = inputs.ligandCount > 0 ? inputs.ligandCount : 25;
              return {
                min: Math.max(1, current / 100),
                max: Math.max(100, Math.min(100000, current * 100)),
              };
            },
            setValue: (baseInputs, value) => ({ ...baseInputs, ligandCount: value }),
          };
    case "probeFootprintNm":
      return {
        id: sweepId,
        label: "Probe footprint",
        units: "nm",
        scale: "linear",
        currentValue: inputs.probeFootprintNm,
        range: () => ({ min: 0.3, max: 50 }),
        setValue: (baseInputs, value) => ({ ...baseInputs, probeFootprintNm: value }),
      };
    case "fluorophoreOffsetNm":
      return {
        id: sweepId,
        label: "Fluorophore offset",
        units: "nm",
        scale: "linear",
        currentValue: inputs.fluorophoreOffsetNm,
        range: () => ({ min: 0, max: 30 }),
        setValue: (baseInputs, value) => ({ ...baseInputs, fluorophoreOffsetNm: value }),
      };
    case "fluorophoresPerProbe":
      return {
        id: sweepId,
        label: "Fluorophores per probe",
        units: "count",
        scale: "discrete",
        currentValue: inputs.fluorophoresPerProbe,
        range: () => ({ min: 1, max: 8 }),
        setValue: (baseInputs, value) => ({ ...baseInputs, fluorophoresPerProbe: Math.round(value) }),
      };
    case "proximityThresholdNm":
      return {
        id: sweepId,
        label: "Proximity threshold",
        units: "nm",
        scale: "linear",
        currentValue: inputs.proximityThresholdNm,
        range: () => ({ min: 2, max: 15 }),
        setValue: (baseInputs, value) => ({ ...baseInputs, proximityThresholdNm: value }),
      };
    default:
      return getSweepDescriptor(inputs, "probeConcentrationNm");
  }
}

function buildSweepValues(descriptor) {
  const { min, max } = descriptor.range();
  if (!Number.isFinite(min) || !Number.isFinite(max) || max <= min) {
    return [descriptor.currentValue];
  }

  if (descriptor.scale === "discrete") {
    const values = [];
    for (let value = Math.round(min); value <= Math.round(max); value += 1) {
      values.push(value);
    }
    return values;
  }

  if (descriptor.scale === "log") {
    const safeMin = Math.max(min, 1e-6);
    const safeMax = Math.max(max, safeMin * 10);
    const start = Math.log10(safeMin);
    const end = Math.log10(safeMax);
    return Array.from({ length: SWEEP_POINT_COUNT }, (_, index) => {
      const fraction = index / (SWEEP_POINT_COUNT - 1);
      return 10 ** (start + (end - start) * fraction);
    });
  }

  return Array.from({ length: SWEEP_POINT_COUNT }, (_, index) => {
    const fraction = index / (SWEEP_POINT_COUNT - 1);
    return min + (max - min) * fraction;
  });
}

function normalizeSweepX(value, descriptor, min, max) {
  if (descriptor.scale === "log") {
    const safeMin = Math.max(min, 1e-6);
    const safeMax = Math.max(max, safeMin * 10);
    return (
      (Math.log10(Math.max(value, safeMin)) - Math.log10(safeMin)) /
      (Math.log10(safeMax) - Math.log10(safeMin))
    );
  }
  return (value - min) / (max - min);
}

function formatSweepValue(value, descriptor) {
  const decimals =
    descriptor.scale === "discrete" || descriptor.units === "count"
      ? 0
      : descriptor.scale === "log"
        ? 2
        : 1;
  return `${formatCompactNumber(value, decimals)} ${descriptor.units}`.trim();
}

function generateSweepData(baseInputs) {
  const descriptor = getSweepDescriptor(baseInputs, $("sweep-variable").value);
  const values = buildSweepValues(descriptor);
  const points = values.map((value) => {
    const variedInputs = descriptor.setValue(baseInputs, value);
    return {
      x: value,
      model: computeAnalyticModel(variedInputs),
    };
  });

  return {
    descriptor,
    points,
    currentValue: descriptor.currentValue,
    min: values[0],
    max: values[values.length - 1],
  };
}

function drawSweepPlot(canvasId, sweep, series, options = {}) {
  const canvas = $(canvasId);
  const ctx = resizeCanvasForDpr(canvas);
  const width = canvas.clientWidth;
  const height = canvas.clientHeight;
  const pad = { top: 14, right: 16, bottom: 30, left: 46 };
  const plotWidth = Math.max(10, width - pad.left - pad.right);
  const plotHeight = Math.max(10, height - pad.top - pad.bottom);
  ctx.clearRect(0, 0, width, height);

  const allValues = series.flatMap((entry) =>
    sweep.points
      .map((point) => entry.getY(point.model))
      .filter((value) => Number.isFinite(value))
  );
  const referenceValues = (options.referenceLines || []).map((entry) => entry.value);
  const rawMax = Math.max(0, ...allValues, ...referenceValues);
  const yMax = rawMax > 10 ? Math.ceil(rawMax / 10) * 10 : Math.max(10, Math.ceil(rawMax * 1.2));
  const xToCanvas = (value) =>
    pad.left + normalizeSweepX(value, sweep.descriptor, sweep.min, sweep.max) * plotWidth;
  const yToCanvas = (value) => pad.top + plotHeight - (value / yMax) * plotHeight;

  ctx.strokeStyle = "rgba(31, 35, 48, 0.08)";
  ctx.lineWidth = 1;
  for (let step = 0; step <= 4; step += 1) {
    const fraction = step / 4;
    const y = pad.top + plotHeight - fraction * plotHeight;
    ctx.beginPath();
    ctx.moveTo(pad.left, y);
    ctx.lineTo(width - pad.right, y);
    ctx.stroke();

    const value = fraction * yMax;
    ctx.fillStyle = "rgba(93, 100, 116, 0.82)";
    ctx.font = "12px Avenir Next, Segoe UI, sans-serif";
    ctx.textAlign = "right";
    ctx.textBaseline = "middle";
    ctx.fillText(formatCompactNumber(value, value >= 10 ? 0 : 1), pad.left - 8, y);
  }

  for (const reference of options.referenceLines || []) {
    if (reference.value > yMax) {
      continue;
    }
    const y = yToCanvas(reference.value);
    ctx.save();
    ctx.setLineDash(reference.dash || [4, 4]);
    ctx.strokeStyle = reference.color;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(pad.left, y);
    ctx.lineTo(width - pad.right, y);
    ctx.stroke();
    ctx.restore();
  }

  ctx.strokeStyle = "rgba(31, 35, 48, 0.26)";
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(pad.left, pad.top);
  ctx.lineTo(pad.left, pad.top + plotHeight);
  ctx.lineTo(width - pad.right, pad.top + plotHeight);
  ctx.stroke();

  const currentX = xToCanvas(sweep.currentValue);
  ctx.save();
  ctx.setLineDash([5, 5]);
  ctx.strokeStyle = "rgba(31, 35, 48, 0.34)";
  ctx.beginPath();
  ctx.moveTo(currentX, pad.top);
  ctx.lineTo(currentX, pad.top + plotHeight);
  ctx.stroke();
  ctx.restore();

  series.forEach((entry) => {
    const plotted = sweep.points
      .map((point) => ({
        x: xToCanvas(point.x),
        y: entry.getY(point.model),
      }))
      .filter((point) => Number.isFinite(point.y));

    if (!plotted.length) {
      return;
    }

    ctx.save();
    ctx.strokeStyle = entry.color;
    ctx.lineWidth = entry.lineWidth || 2.6;
    ctx.lineJoin = "round";
    ctx.lineCap = "round";
    if (entry.dash) {
      ctx.setLineDash(entry.dash);
    }
    ctx.beginPath();
    plotted.forEach((point, index) => {
      const y = yToCanvas(point.y);
      if (index === 0) {
        ctx.moveTo(point.x, y);
      } else {
        ctx.lineTo(point.x, y);
      }
    });
    ctx.stroke();
    ctx.restore();
  });

  ctx.fillStyle = "rgba(93, 100, 116, 0.82)";
  ctx.font = "12px Avenir Next, Segoe UI, sans-serif";
  ctx.textBaseline = "top";
  ctx.textAlign = "left";
  ctx.fillText(formatSweepValue(sweep.min, sweep.descriptor), pad.left, pad.top + plotHeight + 10);
  ctx.textAlign = "right";
  ctx.fillText(formatSweepValue(sweep.max, sweep.descriptor), width - pad.right, pad.top + plotHeight + 10);
  ctx.textAlign = "center";
  ctx.fillText("current", currentX, pad.top + 4);
}

function renderSweepPlots(sweep) {
  drawSweepPlot(
    "crowding-sweep-canvas",
    sweep,
    [
      {
        color: "#7c9885",
        getY: (model) => model.bindingRetention * 100,
      },
      {
        color: "#dd6e42",
        getY: (model) => model.complexCoverage * 100,
      },
    ],
    {
      referenceLines: [
        { value: 10, color: "rgba(184, 138, 25, 0.45)" },
        { value: 20, color: "rgba(210, 103, 40, 0.4)" },
        { value: 30, color: "rgba(179, 57, 81, 0.38)" },
      ],
    }
  );

  const showMolPercentSeries = sweep.points.some((point) => point.model.isMembraneDyeLike);
  $("proximity-secondary-legend").classList.toggle("hidden", !showMolPercentSeries);
  const proximitySeries = [
    {
      color: "#b33951",
      getY: (model) => model.closeNeighborFraction * 100,
    },
  ];
  if (showMolPercentSeries) {
    proximitySeries.push({
      color: "#246a73",
      dash: [6, 5],
      getY: (model) => (model.isMembraneDyeLike ? model.fluorophoreEquivalentMolPercent : null),
    });
  }

  drawSweepPlot("proximity-sweep-canvas", sweep, proximitySeries, {
    referenceLines: showMolPercentSeries
      ? [
          { value: 1, color: "rgba(184, 138, 25, 0.4)" },
          { value: 2, color: "rgba(210, 103, 40, 0.35)" },
          { value: 7, color: "rgba(179, 57, 81, 0.32)" },
        ]
      : [],
  });
}

function updateSweepUi(baseInputs) {
  const sweep = generateSweepData(baseInputs);
  lastSweep = sweep;
  $("sweep-summary").textContent =
    `Varying ${sweep.descriptor.label.toLowerCase()} from ${formatSweepValue(sweep.min, sweep.descriptor)} to ${formatSweepValue(sweep.max, sweep.descriptor)} while holding all other settings fixed. ` +
    `The sweep uses the fast preview model so it stays responsive while you explore the shape of the regime.`;
  renderSweepPlots(sweep);
}

function buildNotes(model) {
  const notes = [];

  notes.push(model.modelExplanation);
  notes.push(
    `Scenario mode: ${model.targetClassProfile.label} with ${model.distributionProfile.label.toLowerCase()} surface organization.`
  );

  if (model.curvatureMultiplier > 1.03) {
    notes.push(
      `Automatic curvature correction is active: the bound-complex exclusion footprint is inflated by about ${formatNumber((model.curvatureMultiplier - 1) * 100, 0)}% on this vesicle size.`
    );
  }

  if (model.distributionMode !== "uniform") {
    notes.push(
      `Clustered-target mode reduces the geometry ceiling to about ${formatNumber(model.distributionGeometry.clusterPenaltyFactor * 100, 0)}% of the uniform estimate, so the uniform case should be interpreted as an optimistic upper bound.`
    );
  }

  if (model.ligandAbundanceMode === "molpercent") {
    notes.push(
      `${formatNumber(model.ligandMolPercent, 2)} mol% with ${formatNumber(model.lipidAreaNm2, 2)} nm^2 per lipid gives about ` +
      `${formatCount(model.derivedLigandCount)} target lipids in the accessible outer leaflet before the separate accessibility slider is applied.`
    );
    notes.push(
      "In lipid mol% mode, the ligand-surface-coverage bar uses lipid area per molecule rather than the separate ligand footprint, so membrane occupancy stays physically interpretable."
    );
  }

  if (model.derivedLigandCount > 5000) {
    notes.push(
      "This looks like a lipid-like dense field rather than a sparse protein-marker scenario. In that regime the main bottleneck usually shifts from ligand supply to probe footprint and fluorophore density."
    );
  }

  if (model.accessibleLigands <= 0) {
    notes.push("No accessible ligands are currently defined, so the model predicts no bound probes.");
    return notes;
  }

  if (model.probesAvailablePerParticle !== null) {
    const ratio = model.geometryCeiling > 0 ? model.probesAvailablePerParticle / model.geometryCeiling : 0;
    if (ratio < 1) {
      notes.push("Bulk stoichiometry is below the geometry ceiling, so probe amount is expected to suppress occupancy before the vesicle surface fully saturates.");
    } else if (ratio < 3) {
      notes.push("Probe is present, but not in strong excess over the geometry ceiling. Small changes in particle concentration or staining efficiency could shift the assay into probe limitation.");
    } else {
      notes.push("Probe is in comfortable excess over the geometry ceiling, so the dominant limitation is more likely to be target abundance or surface packing.");
    }
  }

  if (model.bindingActiveFraction < 0.999) {
    notes.push(
      `Only ${formatNumber(model.bindingActiveFraction * 100, 0)}% of the accessibility-adjusted ligand pool is currently treated as binding-active, so this scenario includes an explicit equilibrium / staining-efficiency correction before geometry is evaluated.`
    );
  }

  if (model.probeAvailabilityFraction < 0.999) {
    notes.push(
      `Only ${formatNumber(model.probeAvailabilityFraction * 100, 0)}% of bulk probe is treated as effectively available to the EVs after losses to off-target particles, adsorption, or inactive fraction are folded in.`
    );
  }

  if (model.derivedLigandCount > model.ligandCapacityAnalytical) {
    notes.push(
      "The requested ligand abundance exceeds the close-packed ligand capacity for the chosen footprint, so the ligand state itself is already geometrically stressed."
    );
  }

  if (model.bindableProbes < model.accessibleLigands) {
    notes.push(
      `${formatCount(model.accessibleLigands - model.bindableProbes)} accessible ligands are predicted to remain unoccupied because the bound complexes outgrow the available vesicle surface.`
    );
  } else {
    notes.push(
      "Probe capacity does not appear to be the dominant limiter here; any weak signal is more likely to come from accessibility, affinity, or instrument sensitivity."
    );
  }

  if (model.targetClass === "protein") {
    if (model.bindableProbes < 100 && (model.fluorophoreSpacingNm === null || model.fluorophoreSpacingNm > 1.5 * model.proximityThresholdNm)) {
      notes.push(
        "For a protein-target antibody panel in this density range, steric packing is more plausible than inter-probe homo-FRET as the dominant signal limiter."
      );
    } else if (model.closeNeighborFraction > 0.18 || (model.fluorophoreSpacingNm !== null && model.fluorophoreSpacingNm < 1.25 * model.proximityThresholdNm)) {
      notes.push(
        "This protein-target scenario is dense enough that inter-probe proximity may start to compress signal, although intramolecular quenching on bright conjugates is still a separate issue."
      );
    } else {
      notes.push("Protein-target fluorophore spacing stays in a regime where instrument sensitivity and conjugate design are usually more important than homo-FRET.");
    }
  } else if (
    model.isMembraneDyeLike &&
    model.membraneDyeRisk === "low" &&
    model.closeNeighborFraction > 0.25
  ) {
    notes.push(
      "The geometric spacing screen is cautious here, but the equivalent membrane-dye load is still below the stronger published self-quenching band. This looks more like an early-warning regime than a guaranteed quenching failure."
    );
  } else if (model.targetClass === "glycolipid") {
    if (model.closeNeighborFraction > 0.18) {
      notes.push(
        "For glycolipid-like targets, high ligand abundance can push the assay into a mixed regime where both packing and fluorophore crowding matter."
      );
    } else {
      notes.push("Glycolipid-like targets can outnumber available probes by orders of magnitude, so probe supply and local packing often matter before strong fluorophore self-quenching does.");
    }
  } else if (model.closeNeighborFraction > 0.25) {
    notes.push(
      "A large fraction of fluorophores are predicted to have a near neighbor inside the chosen threshold, so homo-FRET or self-quenching becomes a realistic concern."
    );
  } else if (model.closeNeighborFraction > 0.05) {
    notes.push(
      "Fluorophore proximity is not extreme, but it is high enough that signal compression could start to matter for bright or heavily labeled conjugates."
    );
  } else {
    notes.push("Fluorophore spacing stays comfortably above the chosen threshold in this simplified scenario.");
  }

  notes.push(model.benchmarks.coverage.detail);

  if (model.targetClass === "protein" && model.vesicleDiameterNm >= 60 && model.vesicleDiameterNm <= 150) {
    notes.push(model.benchmarks.tetraspanin.detail);
  }

  if (model.isMembraneDyeLike) {
    notes.push(model.benchmarks.dye.detail);
  }

  if (model.fluorophoresPerProbe > 4) {
    notes.push(
      "Very high fluorophore-per-probe values still carry a separate intramolecular self-quenching risk that this model does not resolve explicitly."
    );
  }

  notes.push(model.targetClassProfile.proximityNote);

  return notes;
}

function riskText(risk) {
  const normalized = risk === "none" ? "low" : risk;
  return normalized.charAt(0).toUpperCase() + normalized.slice(1);
}

function setRiskVisual(id, risk) {
  const element = $(id);
  element.textContent = riskText(risk);
  element.classList.remove("risk-low", "risk-moderate", "risk-high", "risk-severe");
  element.classList.add(`risk-${risk === "none" ? "low" : risk}`);
}

function updateBenchmarkTile(id, benchmark) {
  const tile = $(id);
  tile.classList.remove(
    "benchmark-low",
    "benchmark-moderate",
    "benchmark-high",
    "benchmark-severe",
    "benchmark-muted"
  );
  tile.classList.add(`benchmark-${benchmark.state}`);
  $(`${id}-headline`).textContent = benchmark.headline;
  $(`${id}-detail`).textContent = benchmark.detail;
}

function setMcUiState({ modeLabel, message, running = false, progress = 0 }) {
  $("compute-mode-pill").textContent = modeLabel;
  $("mc-status-text").textContent = message;
  $("mc-progress-track").classList.toggle("hidden", !running);
  $("mc-progress-bar").style.width = `${clamp(progress, 0, 1) * 100}%`;
}

function updateModeSummaryText() {
  $("model-mode-summary").textContent = getSelectedModelMode() === "mc"
    ? "Monte Carlo mode is active. The app shows a quick fast preview immediately, then refines the current scenario with repeated discrete random-on-sphere packing."
    : "Preview mode is active. Live interaction stays on the fast browser-side estimate so the page remains responsive while you explore.";
}

function updateBar(id, fraction) {
  $(id).style.width = `${clamp(fraction * 100, 0, 100)}%`;
}

function resizeCanvasForDpr(canvas) {
  const ratio = window.devicePixelRatio || 1;
  const displayWidth = canvas.clientWidth;
  const displayHeight = canvas.clientHeight;
  const width = Math.round(displayWidth * ratio);
  const height = Math.round(displayHeight * ratio);
  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width;
    canvas.height = height;
  }
  const ctx = canvas.getContext("2d");
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  return ctx;
}

function projectPoint(point, centerX, centerY, radiusPx) {
  return {
    x: centerX + point[0] * radiusPx,
    y: centerY - point[1] * radiusPx,
    z: point[2],
  };
}

function rotateAroundX(point, angle) {
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  return [
    point[0],
    point[1] * cos - point[2] * sin,
    point[1] * sin + point[2] * cos,
  ];
}

function rotateAroundY(point, angle) {
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  return [
    point[0] * cos + point[2] * sin,
    point[1],
    -point[0] * sin + point[2] * cos,
  ];
}

function animateSurfacePoint(point, timeSeconds) {
  const tumbleY = timeSeconds * 0.14;
  const wobbleX = Math.sin(timeSeconds * 0.55) * 0.16;
  return rotateAroundX(rotateAroundY(point, tumbleY), wobbleX);
}

function drawSurfacePopulation(ctx, points, centerX, centerY, radiusPx, pointRadiusPx, frontFill, backFill, strokeStyle = null) {
  const sorted = [...points].sort((a, b) => a[2] - b[2]);
  sorted.forEach((point) => {
    const projected = projectPoint(point, centerX, centerY, radiusPx);
    ctx.fillStyle = point[2] >= 0 ? frontFill : backFill;
    ctx.beginPath();
    ctx.arc(projected.x, projected.y, pointRadiusPx, 0, Math.PI * 2);
    ctx.fill();
    if (strokeStyle && point[2] >= 0) {
      ctx.strokeStyle = strokeStyle;
      ctx.lineWidth = 1.3;
      ctx.stroke();
    }
  });
}

function drawVesicle(model, timestampMs = performance.now()) {
  const canvas = $("vesicle-canvas");
  if (!canvas) {
    return;
  }
  const ctx = resizeCanvasForDpr(canvas);
  const width = canvas.clientWidth;
  const height = canvas.clientHeight;
  if (!width || !height) {
    return;
  }
  const timeSeconds = timestampMs / 1000;
  const centerX = width / 2 + Math.sin(timeSeconds * 0.42) * 4;
  const centerY = height / 2 + Math.sin(timeSeconds * 0.78) * 7;
  const vesicleRadiusPx = Math.min(width, height) * 0.32 * (1 + Math.sin(timeSeconds * 0.9) * 0.012);

  ctx.clearRect(0, 0, width, height);

  ctx.fillStyle = "rgba(85, 67, 34, 0.09)";
  ctx.beginPath();
  ctx.ellipse(centerX, centerY + vesicleRadiusPx * 1.15, vesicleRadiusPx * 0.68, vesicleRadiusPx * 0.18, 0, 0, Math.PI * 2);
  ctx.fill();

  const highlightX = centerX - vesicleRadiusPx * 0.22 + Math.cos(timeSeconds * 0.38) * 10;
  const highlightY = centerY - vesicleRadiusPx * 0.34 + Math.sin(timeSeconds * 0.31) * 6;
  const glow = ctx.createRadialGradient(
    highlightX,
    highlightY,
    vesicleRadiusPx * 0.1,
    centerX,
    centerY,
    vesicleRadiusPx * 1.2
  );
  glow.addColorStop(0, "rgba(255,255,255,0.95)");
  glow.addColorStop(0.5, "rgba(206, 222, 224, 0.55)");
  glow.addColorStop(1, "rgba(145, 182, 186, 0.18)");
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(centerX, centerY, vesicleRadiusPx, 0, Math.PI * 2);
  ctx.fill();

  const innerSheen = ctx.createRadialGradient(
    centerX + vesicleRadiusPx * 0.16,
    centerY + vesicleRadiusPx * 0.12,
    vesicleRadiusPx * 0.05,
    centerX,
    centerY,
    vesicleRadiusPx * 0.95
  );
  innerSheen.addColorStop(0, "rgba(255,255,255,0.16)");
  innerSheen.addColorStop(0.5, "rgba(255,255,255,0.03)");
  innerSheen.addColorStop(1, "rgba(255,255,255,0)");
  ctx.fillStyle = innerSheen;
  ctx.beginPath();
  ctx.arc(centerX, centerY, vesicleRadiusPx * 0.9, 0, Math.PI * 2);
  ctx.fill();

  ctx.lineWidth = 20;
  ctx.strokeStyle = "rgba(36, 106, 115, 0.16)";
  ctx.beginPath();
  ctx.arc(centerX, centerY, vesicleRadiusPx + 4, 0, Math.PI * 2);
  ctx.stroke();

  ctx.lineWidth = 6;
  ctx.strokeStyle = "rgba(36, 106, 115, 0.45)";
  ctx.beginPath();
  ctx.arc(centerX, centerY, vesicleRadiusPx, 0, Math.PI * 2);
  ctx.stroke();

  const ligandRadiusPx = clamp((model.ligandFootprintNm / model.vesicleDiameterNm) * vesicleRadiusPx * 2.5, 1.1, 5.2);
  const probeRadiusPx = clamp((model.probeFootprintNm / model.vesicleDiameterNm) * vesicleRadiusPx * 2.8, 2.2, 8.0);

  const ligandPoints = (model.visualization?.ligandPoints || []).map((point) =>
    animateSurfacePoint(point, timeSeconds)
  );
  drawSurfacePopulation(
    ctx,
    ligandPoints,
    centerX,
    centerY,
    vesicleRadiusPx * 0.92,
    ligandRadiusPx,
    "rgba(36, 106, 115, 0.58)",
    "rgba(36, 106, 115, 0.18)"
  );

  const acceptedPoints = (model.visualization?.acceptedPoints || []).map((point) =>
    animateSurfacePoint(point, timeSeconds)
  );
  drawSurfacePopulation(
    ctx,
    acceptedPoints,
    centerX,
    centerY,
    vesicleRadiusPx * 1.02,
    probeRadiusPx,
    "rgba(221, 110, 66, 0.92)",
    "rgba(221, 110, 66, 0.34)",
    "rgba(255, 248, 240, 0.62)"
  );
}

function updateModelUi(model) {
  updateModeSummaryText();

  $("surface-area").textContent = `${formatNumber(model.accessibleSurfaceAreaNm2, 0)} nm^2`;
  $("ligand-capacity").textContent = formatCount(model.ligandCapacityAnalytical);
  $("complex-capacity").textContent = formatCount(model.complexCapacityAnalytical);
  $("bound-probes").textContent = formatNumber(model.bindableProbes, 1);
  $("ligand-spacing").textContent = model.ligandSpacingNm === null
    ? "n/a"
    : `${formatNumber(model.ligandSpacingNm, 1)} nm`;
  $("fluorophore-spacing").textContent = model.fluorophoreSpacingNm === null
    ? "n/a"
    : `${formatNumber(model.fluorophoreSpacingNm, 1)} nm`;

  setRiskVisual("crowding-risk", model.crowdingRisk);
  setRiskVisual("proximity-risk", model.proximityRisk);

  $("crowding-detail").textContent = model.accessibleLigands > 0
    ? `${formatNumber(model.geometryCeiling, 1)} of ${formatNumber(model.accessibleLigands, 1)} accessible ligands remain bindable before bulk probe amount is considered, after curvature and distribution penalties are applied.`
    : "No accessible ligands are currently available for binding.";
  $("proximity-detail").textContent = model.isMembraneDyeLike
    ? `${formatNumber(model.closeNeighborFraction * 100, 1)}% of labels are expected to have a neighbor inside ${formatNumber(model.proximityThresholdNm, 1)} nm, and the bound label load is about ${formatNumber(model.fluorophoreEquivalentMolPercent, 2)} mol% of the outer leaflet.`
    : model.targetClass === "protein"
      ? `${formatNumber(model.closeNeighborFraction * 100, 1)}% of labels are expected to have a neighbor inside ${formatNumber(model.proximityThresholdNm, 1)} nm. For protein-target antibody panels, this is usually secondary to steric packing unless the EV is very densely labeled.`
      : `${formatNumber(model.closeNeighborFraction * 100, 1)}% of labels are expected to have a neighbor inside ${formatNumber(model.proximityThresholdNm, 1)} nm.`;

  const headline = model.crowdingRisk === "severe" || model.proximityRisk === "severe"
    ? "Geometry-limited"
    : model.crowdingRisk === "high" || model.proximityRisk === "high"
      ? "Caution"
      : model.crowdingRisk === "moderate" || model.proximityRisk === "moderate"
        ? "Watch closely"
        : "Balanced";
  $("headline-pill").textContent = headline;

  $("ligand-coverage-text").textContent = `${formatNumber(model.ligandCoverage * 100, 1)}%`;
  $("complex-coverage-text").textContent = `${formatNumber(model.complexCoverage * 100, 1)}%`;
  $("binding-retention-text").textContent = `${formatNumber(model.bindingRetention * 100, 1)}%`;
  $("close-neighbor-text").textContent = `${formatNumber(model.closeNeighborFraction * 100, 1)}%`;
  $("probes-per-particle").textContent = model.probesAvailablePerParticle === null
    ? "n/a"
    : formatNumber(model.probesAvailablePerParticle, 1);
  $("geometry-ceiling").textContent = formatNumber(model.geometryCeiling, 1);
  $("final-ceiling").textContent = formatNumber(model.bindableProbes, 1);
  $("limiter-label").textContent = model.limiter.label;
  $("limiter-detail").textContent = model.limiter.detail;

  updateBar("ligand-coverage-bar", model.ligandCoverage);
  updateBar("complex-coverage-bar", model.complexCoverage);
  updateBar("binding-retention-bar", model.bindingRetention);
  updateBar("close-neighbor-bar", model.closeNeighborFraction);

  updateBenchmarkTile("coverage-benchmark", model.benchmarks.coverage);
  updateBenchmarkTile("tetraspanin-benchmark", model.benchmarks.tetraspanin);
  updateBenchmarkTile("dye-benchmark", model.benchmarks.dye);

  $("viz-caption").textContent = model.visualization?.note || "";
}

function updateNotes(model) {
  const notesList = $("notes-list");
  notesList.replaceChildren();
  buildNotes(model).forEach((note) => {
    const item = document.createElement("li");
    item.textContent = note;
    notesList.append(item);
  });
}

function updateAll() {
  updateLigandAbundanceUi();
  updateEstimatorUI("ligand");
  updateEstimatorUI("probe");
  syncModelModeToggle();
  const inputs = readInputs();
  const model = computeAnalyticModel(inputs);
  lastModel = model;
  updateModelUi(model);
  updateSweepUi(inputs);
  updateNotes(model);
  drawVesicle(model);

  if (getSelectedModelMode() === "preview") {
    mcPendingAutoRun = false;
    if (mcRunning) {
      mcRunToken += 1;
      mcRunning = false;
    }
    setMcUiState({
      modeLabel: "Preview",
      message:
        "Preview mode is active. Live updates stay on the fast estimate until you switch to Monte Carlo simulation.",
    });
    return;
  }

  if (!mcRunning) {
    setMcUiState({
      modeLabel: "Monte Carlo",
      message:
        "Monte Carlo mode is active. Showing the fast preview immediately while the discrete packing model runs for the current scenario.",
    });
    handleComputeMc();
  } else {
    mcPendingAutoRun = true;
  }
}

async function handleComputeMc() {
  if (mcRunning || getSelectedModelMode() !== "mc") {
    return;
  }

  const inputs = readInputs();
  const signature = JSON.stringify(inputs);
  const token = ++mcRunToken;
  mcRunning = true;
  mcPendingAutoRun = false;
  setMcUiState({
    modeLabel: "Computing",
    message: `Running Monte Carlo for the current scenario with ${formatCount(inputs.mcRepeats)} repeats...`,
    running: true,
    progress: 0,
  });
  let rerunNeeded = false;

  try {
    const model = await computeMonteCarloModelAsync(inputs, (progress) => {
      if (token !== mcRunToken) {
        return;
      }
      setMcUiState({
        modeLabel: "Computing",
        message: `Running Monte Carlo for the current scenario... ${formatNumber(progress * 100, 0)}%`,
        running: true,
        progress,
      });
    });

    if (token !== mcRunToken) {
      return;
    }

    if (getSelectedModelMode() !== "mc") {
      return;
    }

    if (JSON.stringify(readInputs()) !== signature) {
      rerunNeeded = true;
      setMcUiState({
        modeLabel: "Monte Carlo",
        message:
          "Inputs changed during the Monte Carlo run. Keeping the fast preview visible while a fresh Monte Carlo run starts.",
      });
      return;
    }

    lastModel = model;
    updateModelUi(model);
    updateNotes(model);
    drawVesicle(model);
    setMcUiState({
      modeLabel: "Monte Carlo",
      message: `Monte Carlo mode is active. Current discrete result uses ${formatCount(inputs.mcRepeats)} repeats.`,
    });
  } catch (error) {
    setMcUiState({
      modeLabel: "Monte Carlo",
      message: `Monte Carlo failed: ${error.message}. The fast preview remains visible while you adjust settings.`,
    });
  } finally {
    if (token === mcRunToken) {
      mcRunning = false;
    }
    if (token === mcRunToken && getSelectedModelMode() === "mc" && (mcPendingAutoRun || rerunNeeded)) {
      mcPendingAutoRun = false;
      window.setTimeout(handleComputeMc, 0);
    }
  }
}

function startAnimationLoop() {
  if (animationFrameId !== null) {
    return;
  }

  function frame(timestampMs) {
    if (lastModel) {
      drawVesicle(lastModel, timestampMs);
    }
    animationFrameId = window.requestAnimationFrame(frame);
  }

  animationFrameId = window.requestAnimationFrame(frame);
}

function init() {
  populatePresetSelect("ligand-preset", LIGAND_PRESETS);
  populatePresetSelect("probe-preset", PROBE_PRESETS);
  $("ligand-preset").value = "globular50";
  $("probe-preset").value = "igg";

  bindLinearInputs("vesicle-diameter", "vesicle-diameter-number");
  bindLinearInputs("surface-accessible", "surface-accessible-number");
  bindCountInputs("ligand-count", "ligand-count-number");
  bindLinearInputs("ligand-mol-percent", "ligand-mol-percent-number");
  bindLinearInputs("lipid-area", "lipid-area-number");
  bindLinearInputs("ligand-accessible", "ligand-accessible-number");
  bindLinearInputs("ligand-footprint", "ligand-footprint-number");
  bindLinearInputs("ligand-multiplier", "ligand-multiplier-number");
  bindLinearInputs("ligand-pdb-multiplier", "ligand-pdb-multiplier-number");
  bindLinearInputs("probe-footprint", "probe-footprint-number");
  bindLinearInputs("probe-multiplier", "probe-multiplier-number");
  bindLinearInputs("probe-pdb-multiplier", "probe-pdb-multiplier-number");
  bindLinearInputs("steric-buffer", "steric-buffer-number");
  bindLinearInputs("fluorophore-offset", "fluorophore-offset-number");
  bindLinearInputs("fluorophores-per-probe", "fluorophores-per-probe-number");
  bindLinearInputs("proximity-threshold", "proximity-threshold-number");
  bindLinearInputs("binding-active-fraction", "binding-active-fraction-number");
  bindLinearInputs("mc-repeats", "mc-repeats-number");
  bindLinearInputs("probe-availability", "probe-availability-number");

  ["ligand-mw", "probe-mw", "ligand-mode", "ligand-preset", "probe-mode", "probe-preset", "ligand-abundance-mode", "target-class", "distribution-mode", "particle-concentration", "probe-concentration", "sweep-variable", "model-mode-toggle"].forEach((id) => {
    $(id).addEventListener("input", scheduleUpdate);
    $(id).addEventListener("change", scheduleUpdate);
  });

  ["ligand-apply-estimate", "probe-apply-estimate"].forEach((id) => {
    $(id).addEventListener("click", () => applySuggestedSize(id.startsWith("ligand") ? "ligand" : "probe"));
  });
  $("how-it-works-toggle").addEventListener("click", () => {
    const expanded = $("how-it-works-toggle").getAttribute("aria-expanded") === "true";
    $("how-it-works-toggle").setAttribute("aria-expanded", String(!expanded));
    $("how-it-works-toggle").textContent = expanded
      ? "How does this work?"
      : "Hide software overview";
    $("how-it-works-panel").classList.toggle("hidden", expanded);
  });

  ["ligand", "probe"].forEach((role) => {
    ["mode", "preset", "mw", "multiplier", "pdb-multiplier"].forEach((suffix) => {
      const element = $(`${role}-${suffix}`);
      if (element) {
        element.addEventListener("input", scheduleUpdate);
        element.addEventListener("change", scheduleUpdate);
      }
    });
    setupFileInput(role);
  });

  $("ligand-count").value = countToSlider(parseInt($("ligand-count-number").value, 10));
  syncModelModeToggle();
  updateModeSummaryText();
  window.addEventListener("resize", () => {
    if (lastModel) {
      drawVesicle(lastModel);
    }
    if (lastSweep) {
      renderSweepPlots(lastSweep);
    }
  });
  updateAll();
  startAnimationLoop();
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", init, { once: true });
} else {
  init();
}
