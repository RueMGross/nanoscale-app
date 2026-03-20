const HEX_PACKING_EFFICIENCY = Math.PI / (2 * Math.sqrt(3));
const AVOGADRO = 6.02214076e23;

const TARGET_CLASS_PROFILES = {
  protein: {
    label: "Protein target",
    note: "Protein targets are usually limited first by steric packaging rather than raw target count once density rises.",
  },
  glycolipid: {
    label: "Glycolipid target",
    note: "Glycolipid-like targets can outnumber available probes by orders of magnitude, so probe supply often matters early.",
  },
  membraneDye: {
    label: "Bulk membrane dye",
    note: "Bulk membrane labeling is the regime where the probe pool is often huge, but packaging and downstream fluorophore density still matter.",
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

function $(id) {
  return document.getElementById(id);
}

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function readNumeric(id, fallback) {
  const value = parseFloat($(id).value);
  return Number.isFinite(value) ? value : fallback;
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

function formatPercent(value, decimals = 1) {
  if (!Number.isFinite(value)) {
    return "n/a";
  }
  return `${formatNumber(value * 100, decimals)}%`;
}

function sphereAreaNm2(radiusNm) {
  return 4 * Math.PI * radiusNm * radiusNm;
}

function areaFromDiameterNm(diameterNm) {
  const radiusNm = diameterNm / 2;
  return Math.PI * radiusNm * radiusNm;
}

function capacityFromArea(areaNm2, footprintNm) {
  if (!Number.isFinite(areaNm2) || areaNm2 <= 0 || !Number.isFinite(footprintNm) || footprintNm <= 0) {
    return 0;
  }
  return Math.floor((areaNm2 * HEX_PACKING_EFFICIENCY) / areaFromDiameterNm(footprintNm));
}

function getTargetClassProfile(targetClass) {
  return TARGET_CLASS_PROFILES[targetClass] || TARGET_CLASS_PROFILES.protein;
}

function getDistributionProfile(distributionMode) {
  return DISTRIBUTION_PROFILES[distributionMode] || DISTRIBUTION_PROFILES.uniform;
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
  };
}

function determineLikelyLimiter(accessibleLigands, geometryCeiling, probesAvailablePerParticle) {
  if (accessibleLigands <= 0) {
    return {
      label: "No accessible ligand",
      detail: "No accessible target is currently available for binding, so the assay is effectively target-limited before stoichiometry or packaging matter.",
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
      detail: "Two ceilings sit within about 15% of each other, so the assay is likely constrained by more than one factor at once.",
    };
  }

  if (first.key === "probe") {
    return {
      label: "Probe amount",
      detail: "The bulk concentration ratio provides fewer probe molecules per particle than the surface could physically accommodate.",
    };
  }

  if (first.key === "packaging") {
    return {
      label: "Surface packaging",
      detail: "The particle surface runs out of physical room for bound complexes before ligand supply or probe amount is exhausted.",
    };
  }

  return {
    label: "Ligand abundance / accessibility",
    detail: "The target itself is the smallest ceiling, so biology, masking, or incomplete availability appears to limit occupancy first.",
  };
}

function bindLinearInputs(rangeId, numberId, callback) {
  const range = $(rangeId);
  const number = $(numberId);
  range.addEventListener("input", () => {
    number.value = range.value;
    callback();
  });
  number.addEventListener("input", () => {
    range.value = number.value;
    callback();
  });
}

function readInputs() {
  return {
    targetClass: $("target-class").value,
    distributionMode: $("distribution-mode").value,
    vesicleDiameterNm: readNumeric("vesicle-diameter-number", 100),
    surfaceAccessibleFraction: readNumeric("surface-accessible-number", 100) / 100,
    ligandAbundanceMode: $("ligand-abundance-mode").value,
    ligandCount: readNumeric("ligand-count", 0),
    ligandMolPercent: readNumeric("ligand-mol-percent-number", 0),
    lipidAreaNm2: readNumeric("lipid-area-number", 0.65),
    ligandAccessibleFraction: readNumeric("ligand-accessible-number", 100) / 100,
    bindingActiveFraction: readNumeric("binding-active-fraction-number", 100) / 100,
    ligandFootprintNm: readNumeric("ligand-footprint-number", 4),
    probeFootprintNm: readNumeric("probe-footprint-number", 10.2),
    stericBufferNm: readNumeric("steric-buffer-number", 2),
    particleConcentrationPerMl: readNumeric("particle-concentration", 1e10),
    probeConcentrationNm: readNumeric("probe-concentration", 100),
    probeAvailabilityFraction: readNumeric("probe-availability-number", 100) / 100,
  };
}

function computeModel(inputs) {
  const vesicleRadiusNm = inputs.vesicleDiameterNm / 2;
  const outerSurfaceAreaNm2 = sphereAreaNm2(vesicleRadiusNm);
  const accessibleSurfaceAreaNm2 = outerSurfaceAreaNm2 * inputs.surfaceAccessibleFraction;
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
  const distributedGeometry = computeDistributedGeometry(
    accessibleLigands,
    accessibleSurfaceAreaNm2,
    complexFootprintNm,
    inputs.distributionMode
  );
  const geometryCeiling = Math.min(accessibleLigands, distributedGeometry.geometryCapacity);
  const finalCeiling = probesAvailablePerParticle === null
    ? geometryCeiling
    : Math.min(geometryCeiling, probesAvailablePerParticle);
  const limiter = determineLikelyLimiter(accessibleLigands, geometryCeiling, probesAvailablePerParticle);
  const geometryRetention = accessibleLigands > 0 ? geometryCeiling / accessibleLigands : 0;
  const finalRetention = accessibleLigands > 0 ? finalCeiling / accessibleLigands : 0;
  const probeExcessRatio =
    probesAvailablePerParticle !== null && geometryCeiling > 0
      ? probesAvailablePerParticle / geometryCeiling
      : null;
  const unoccupiedLigands = Math.max(0, accessibleLigands - finalCeiling);

  return {
    ...inputs,
    outerSurfaceAreaNm2,
    accessibleSurfaceAreaNm2,
    outerLeafletLipidCount,
    derivedLigandCount,
    accessibilityAdjustedLigands,
    accessibleLigands,
    probesAvailablePerParticle,
    baseComplexFootprintNm,
    curvatureMultiplier,
    complexFootprintNm,
    geometryCeiling,
    finalCeiling,
    limiter,
    geometryRetention,
    finalRetention,
    probeExcessRatio,
    unoccupiedLigands,
    distributionGeometry: distributedGeometry,
    targetClassProfile: getTargetClassProfile(inputs.targetClass),
  };
}

function updateLigandModeUi() {
  const mode = $("ligand-abundance-mode").value;
  $("ligand-count-group").classList.toggle("hidden", mode !== "count");
  $("ligand-molpercent-group").classList.toggle("hidden", mode !== "molpercent");
}

function renderBar(barId, textId, value, maxValue, decimals = 1) {
  const ratio = maxValue > 0 ? clamp(value / maxValue, 0, 1) : 0;
  $(barId).style.width = `${ratio * 100}%`;
  $(textId).textContent = formatNumber(value, decimals);
}

function renderNotes(model) {
  const notes = [];
  notes.push(model.targetClassProfile.note);

  if (model.ligandAbundanceMode === "molpercent") {
    notes.push(
      `${formatNumber(model.ligandMolPercent, 2)} mol% with ${formatNumber(model.lipidAreaNm2, 2)} nm^2 per lipid gives about ${formatCount(model.derivedLigandCount)} target lipids in the accessible outer leaflet before accessibility and binding-active corrections.`
    );
  } else {
    notes.push(
      `The current target abundance starts from ${formatCount(model.ligandCount)} ligands per particle before accessibility and binding-active corrections are applied.`
    );
  }

  if (model.distributionMode !== "uniform") {
    notes.push(
      `Clustering lowers the geometry ceiling to about ${formatNumber(model.distributionGeometry.clusterPenaltyFactor * 100, 0)}% of the uniform estimate in this scenario.`
    );
  }

  if (model.probesAvailablePerParticle !== null) {
    if (model.probeExcessRatio !== null && model.probeExcessRatio < 1) {
      notes.push("Probe supply is below the geometry ceiling, so bulk stoichiometry is expected to suppress occupancy before the particle surface fills up.");
    } else if (model.probeExcessRatio !== null && model.probeExcessRatio < 3) {
      notes.push("Probe is present but not in strong excess over the geometry ceiling, so modest changes in particle concentration could shift the assay into probe limitation.");
    } else {
      notes.push("Probe is in excess over the geometry ceiling, so the dominant limitation is more likely to be target abundance or surface packaging.");
    }
  }

  if (model.bindingActiveFraction < 0.999) {
    notes.push(
      `Only ${formatNumber(model.bindingActiveFraction * 100, 0)}% of the accessibility-adjusted ligand pool is treated as binding-active in this scenario.`
    );
  }

  if (model.probeAvailabilityFraction < 0.999) {
    notes.push(
      `Only ${formatNumber(model.probeAvailabilityFraction * 100, 0)}% of bulk probe is treated as effectively available after losses to adsorption, inactive fraction, or off-target sinks.`
    );
  }

  const list = $("notes-list");
  list.replaceChildren();
  notes.forEach((note) => {
    const item = document.createElement("li");
    item.textContent = note;
    list.append(item);
  });
}

function renderAll() {
  updateLigandModeUi();
  const model = computeModel(readInputs());

  $("ligand-summary").textContent = model.ligandAbundanceMode === "molpercent"
    ? `Basic outer-leaflet geometry gives about ${formatCount(model.outerLeafletLipidCount)} lipids in total and ${formatCount(model.derivedLigandCount)} target lipids in the accessible surface patch before the separate ligand-accessible and binding-active sliders are applied.`
    : `After ligand-accessible and binding-active corrections, the model treats about ${formatCount(model.accessibleLigands)} ligands as truly bindable before surface packaging is considered.`;

  $("accessible-ligands").textContent = formatNumber(model.accessibleLigands, 1);
  $("geometry-ceiling").textContent = formatNumber(model.geometryCeiling, 1);
  $("probes-per-particle").textContent = model.probesAvailablePerParticle === null
    ? "n/a"
    : formatNumber(model.probesAvailablePerParticle, 1);
  $("final-ceiling").textContent = formatNumber(model.finalCeiling, 1);

  $("limiter-label").textContent = model.limiter.label;
  $("limiter-detail").textContent = model.limiter.detail;
  $("limiter-badge").textContent = model.limiter.label;

  const maxCeiling = Math.max(
    1,
    model.accessibleLigands,
    model.geometryCeiling,
    model.probesAvailablePerParticle ?? 0,
    model.finalCeiling
  );
  renderBar("ligand-supply-bar", "ligand-supply-text", model.accessibleLigands, maxCeiling, 1);
  renderBar("geometry-ceiling-bar", "geometry-ceiling-text", model.geometryCeiling, maxCeiling, 1);
  renderBar(
    "probe-ceiling-bar",
    "probe-ceiling-text",
    model.probesAvailablePerParticle ?? 0,
    maxCeiling,
    1
  );
  renderBar("final-ceiling-bar", "final-ceiling-text", model.finalCeiling, maxCeiling, 1);

  $("geometry-retention").textContent = formatPercent(model.geometryRetention, 1);
  $("final-retention").textContent = formatPercent(model.finalRetention, 1);
  $("probe-excess").textContent = model.probeExcessRatio === null
    ? "n/a"
    : `${formatNumber(model.probeExcessRatio, model.probeExcessRatio < 10 ? 2 : 1)}x`;
  $("unoccupied-ligands").textContent = formatNumber(model.unoccupiedLigands, 1);

  renderNotes(model);
}

function init() {
  [
    ["vesicle-diameter", "vesicle-diameter-number"],
    ["surface-accessible", "surface-accessible-number"],
    ["ligand-mol-percent", "ligand-mol-percent-number"],
    ["lipid-area", "lipid-area-number"],
    ["ligand-accessible", "ligand-accessible-number"],
    ["binding-active-fraction", "binding-active-fraction-number"],
    ["ligand-footprint", "ligand-footprint-number"],
    ["probe-footprint", "probe-footprint-number"],
    ["steric-buffer", "steric-buffer-number"],
    ["probe-availability", "probe-availability-number"],
  ].forEach(([rangeId, numberId]) => bindLinearInputs(rangeId, numberId, renderAll));

  [
    "target-class",
    "distribution-mode",
    "ligand-abundance-mode",
    "ligand-count",
    "particle-concentration",
    "probe-concentration",
  ].forEach((id) => {
    $(id).addEventListener("input", renderAll);
    $(id).addEventListener("change", renderAll);
  });

  renderAll();
}

init();
