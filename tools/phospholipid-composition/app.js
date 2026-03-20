const state = {
  outerDiameterNm: 100,
  bilayerThicknessNm: 4.2,
  lipids: [
    {
      id: 1,
      name: "Lipid 1",
      molPercent: 100,
      areaNm2: 0.65,
      presetId: "custom",
    },
  ],
  selectedLipidId: 1,
};

let nextLipidId = 2;
let lastVisualization = null;
let animationFrameId = null;
const LIPID_PALETTE = [
  { front: "rgba(36, 106, 115, 0.95)", back: "rgba(36, 106, 115, 0.26)" },
  { front: "rgba(221, 110, 66, 0.95)", back: "rgba(221, 110, 66, 0.26)" },
  { front: "rgba(124, 152, 133, 0.95)", back: "rgba(124, 152, 133, 0.28)" },
  { front: "rgba(179, 57, 81, 0.94)", back: "rgba(179, 57, 81, 0.24)" },
  { front: "rgba(184, 138, 25, 0.95)", back: "rgba(184, 138, 25, 0.26)" },
  { front: "rgba(95, 88, 166, 0.93)", back: "rgba(95, 88, 166, 0.24)" },
];
const LIPID_LITERATURE_PRESETS = [
  {
    id: "custom",
    label: "Custom / manual value",
    shortLabel: "Custom",
    group: "Manual",
    areaNm2: null,
    sourceLabel: "Manual",
    citationUrl: "",
    note: "Enter any area per lipid value manually. Literature presets below remain editable after selection.",
  },
  {
    id: "dlpc",
    label: "DLPC (PC)",
    shortLabel: "DLPC",
    group: "Phosphatidylcholine (PC)",
    areaNm2: 0.632,
    sourceLabel: "Mathai et al. 2008",
    citationUrl: "https://pmc.ncbi.nlm.nih.gov/articles/PMC2174160/",
    note: "Approximate single-component fluid-bilayer area per lipid: 63.2 A^2 (0.632 nm^2).",
  },
  {
    id: "dmpc",
    label: "DMPC (PC)",
    shortLabel: "DMPC",
    group: "Phosphatidylcholine (PC)",
    areaNm2: 0.606,
    sourceLabel: "Mathai et al. 2008",
    citationUrl: "https://pmc.ncbi.nlm.nih.gov/articles/PMC2174160/",
    note: "Approximate single-component fluid-bilayer area per lipid: 60.6 A^2 (0.606 nm^2).",
  },
  {
    id: "dppc",
    label: "DPPC (PC)",
    shortLabel: "DPPC",
    group: "Phosphatidylcholine (PC)",
    areaNm2: 0.643,
    sourceLabel: "Kucerka et al. 2006",
    citationUrl: "https://pmc.ncbi.nlm.nih.gov/articles/PMC1459514/",
    note: "Approximate fully hydrated fluid-phase area per lipid at 50 C: 64.3 A^2 (0.643 nm^2).",
  },
  {
    id: "popc",
    label: "POPC (PC)",
    shortLabel: "POPC",
    group: "Phosphatidylcholine (PC)",
    areaNm2: 0.683,
    sourceLabel: "Mathai et al. 2008",
    citationUrl: "https://pmc.ncbi.nlm.nih.gov/articles/PMC2174160/",
    note: "Approximate single-component fluid-bilayer area per lipid: 68.3 A^2 (0.683 nm^2).",
  },
  {
    id: "dopc",
    label: "DOPC (PC)",
    shortLabel: "DOPC",
    group: "Phosphatidylcholine (PC)",
    areaNm2: 0.724,
    sourceLabel: "Mathai et al. 2008",
    citationUrl: "https://pmc.ncbi.nlm.nih.gov/articles/PMC2174160/",
    note: "Approximate single-component fluid-bilayer area per lipid: 72.4 A^2 (0.724 nm^2).",
  },
  {
    id: "dops",
    label: "DOPS (PS)",
    shortLabel: "DOPS",
    group: "Phosphatidylserine (PS)",
    areaNm2: 0.654,
    sourceLabel: "Mathai et al. 2008",
    citationUrl: "https://pmc.ncbi.nlm.nih.gov/articles/PMC2174160/",
    note: "Approximate single-component fluid-bilayer area per lipid: 65.4 A^2 (0.654 nm^2).",
  },
  {
    id: "dlpe",
    label: "DLPE (PE)",
    shortLabel: "DLPE",
    group: "Phosphatidylethanolamine (PE)",
    areaNm2: 0.512,
    sourceLabel: "Mathai et al. 2008",
    citationUrl: "https://pmc.ncbi.nlm.nih.gov/articles/PMC2174160/",
    note: "Approximate single-component fluid-bilayer area per lipid: 51.2 A^2 (0.512 nm^2).",
  },
];

function $(id) {
  return document.getElementById(id);
}

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function formatNumber(value, decimals = 1) {
  if (!Number.isFinite(value)) {
    return "n/a";
  }
  return value.toLocaleString(undefined, {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
}

function formatCount(value) {
  if (!Number.isFinite(value)) {
    return "n/a";
  }
  return value.toLocaleString(undefined, {
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  });
}

function formatPercent(value, decimals = 2) {
  if (!Number.isFinite(value)) {
    return "n/a";
  }
  return `${formatNumber(value * 100, decimals)}%`;
}

function formatMolPercent(value, decimals = 2) {
  return `${formatNumber(value, decimals)} mol%`;
}

function getPresetById(id) {
  return LIPID_LITERATURE_PRESETS.find((preset) => preset.id === id) || LIPID_LITERATURE_PRESETS[0];
}

function groupedPresets() {
  const order = ["Manual", "Phosphatidylcholine (PC)", "Phosphatidylserine (PS)", "Phosphatidylethanolamine (PE)"];
  return order
    .map((group) => ({
      group,
      presets: LIPID_LITERATURE_PRESETS.filter((preset) => preset.group === group),
    }))
    .filter((entry) => entry.presets.length);
}

function slugify(value) {
  return String(value || "distribution")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48) || "distribution";
}

function csvEscape(value) {
  const text = String(value ?? "");
  if (/[",\n]/.test(text)) {
    return `"${text.replace(/"/g, "\"\"")}"`;
  }
  return text;
}

function shouldAutoRename(currentName, previousPreset, index) {
  const trimmed = String(currentName || "").trim();
  if (!trimmed || /^lipid \d+$/i.test(trimmed)) {
    return true;
  }
  if (previousPreset && previousPreset.id !== "custom") {
    return trimmed === previousPreset.shortLabel || trimmed === previousPreset.label;
  }
  return false;
}

function sphereAreaNm2(radiusNm) {
  return 4 * Math.PI * radiusNm * radiusNm;
}

function dot3(a, b) {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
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

function randomPointOnSphere() {
  const z = -1 + Math.random() * 2;
  const phi = Math.random() * Math.PI * 2;
  const radial = Math.sqrt(Math.max(0, 1 - z * z));
  return [radial * Math.cos(phi), radial * Math.sin(phi), z];
}

function animatePoint(point, timeSeconds) {
  const tumbleY = timeSeconds * 0.15;
  const wobbleX = Math.sin(timeSeconds * 0.52) * 0.16;
  return rotateAroundX(rotateAroundY(point, tumbleY), wobbleX);
}

function drawPopulation(ctx, points, centerX, centerY, radiusPx, pointRadiusPx) {
  const sorted = [...points].sort((a, b) => a.point[2] - b.point[2]);
  sorted.forEach((entry) => {
    const point = entry.point;
    const x = centerX + point[0] * radiusPx;
    const y = centerY - point[1] * radiusPx;
    ctx.fillStyle = point[2] >= 0 ? entry.front : entry.back;
    ctx.beginPath();
    ctx.arc(x, y, pointRadiusPx, 0, Math.PI * 2);
    ctx.fill();
  });
}

function drawVesicleFrame(visualization, model, timestampMs = performance.now()) {
  const canvas = $("vesicle-canvas");
  const ctx = resizeCanvasForDpr(canvas);
  const width = canvas.clientWidth;
  const height = canvas.clientHeight;
  const timeSeconds = timestampMs / 1000;
  const centerX = width / 2 + Math.sin(timeSeconds * 0.42) * 4;
  const centerY = height / 2 + Math.sin(timeSeconds * 0.78) * 7;
  const outerRadiusPx = Math.min(width, height) * 0.31 * (1 + Math.sin(timeSeconds * 0.9) * 0.012);
  const innerRadiusRatio = model.outerRadiusNm > 0
    ? clamp(model.innerRadiusNm / model.outerRadiusNm, 0, 0.96)
    : 0;
  const innerRadiusPx = outerRadiusPx * innerRadiusRatio;

  ctx.clearRect(0, 0, width, height);

  ctx.fillStyle = "rgba(85, 67, 34, 0.09)";
  ctx.beginPath();
  ctx.ellipse(centerX, centerY + outerRadiusPx * 1.17, outerRadiusPx * 0.7, outerRadiusPx * 0.18, 0, 0, Math.PI * 2);
  ctx.fill();

  const glow = ctx.createRadialGradient(
    centerX - outerRadiusPx * 0.18,
    centerY - outerRadiusPx * 0.3,
    outerRadiusPx * 0.08,
    centerX,
    centerY,
    outerRadiusPx * 1.18
  );
  glow.addColorStop(0, "rgba(255,255,255,0.96)");
  glow.addColorStop(0.45, "rgba(204, 221, 223, 0.56)");
  glow.addColorStop(1, "rgba(145, 182, 186, 0.18)");
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(centerX, centerY, outerRadiusPx, 0, Math.PI * 2);
  ctx.fill();

  ctx.lineWidth = 16;
  ctx.strokeStyle = "rgba(36, 106, 115, 0.18)";
  ctx.beginPath();
  ctx.arc(centerX, centerY, outerRadiusPx + 2.5, 0, Math.PI * 2);
  ctx.stroke();

  ctx.lineWidth = 5;
  ctx.strokeStyle = "rgba(36, 106, 115, 0.46)";
  ctx.beginPath();
  ctx.arc(centerX, centerY, outerRadiusPx, 0, Math.PI * 2);
  ctx.stroke();

  if (innerRadiusPx > 6) {
    ctx.lineWidth = 3.5;
    ctx.strokeStyle = "rgba(36, 106, 115, 0.24)";
    ctx.beginPath();
    ctx.arc(centerX, centerY, innerRadiusPx, 0, Math.PI * 2);
    ctx.stroke();
  }

  const outerPoints = visualization.outerPoints.map((entry) => ({
    ...entry,
    point: animatePoint(entry.point, timeSeconds),
  }));
  const innerPoints = visualization.innerPoints.map((entry) => ({
    ...entry,
    point: animatePoint(entry.point, timeSeconds),
  }));

  drawPopulation(ctx, innerPoints, centerX, centerY, innerRadiusPx, clamp(outerRadiusPx * 0.016, 1.2, 3.6));
  drawPopulation(ctx, outerPoints, centerX, centerY, outerRadiusPx * 1.01, clamp(outerRadiusPx * 0.018, 1.5, 4.2));
}

function bindPair(rangeId, numberId, callback) {
  const range = $(rangeId);
  const number = $(numberId);
  range.addEventListener("input", () => {
    number.value = range.value;
    callback(parseFloat(range.value));
  });
  number.addEventListener("input", () => {
    range.value = number.value;
    callback(parseFloat(number.value));
  });
}

function balanceComposition() {
  if (state.lipids.length === 1) {
    state.lipids[0].molPercent = 100;
    return;
  }

  const lastIndex = state.lipids.length - 1;
  const sumEditable = state.lipids
    .slice(0, lastIndex)
    .reduce((sum, lipid) => sum + lipid.molPercent, 0);
  state.lipids[lastIndex].molPercent = clamp(100 - sumEditable, 0, 100);
}

function setMolPercent(index, requestedValue) {
  if (state.lipids.length === 1 || index === state.lipids.length - 1) {
    balanceComposition();
    renderAll();
    return;
  }

  const otherEditableSum = state.lipids
    .slice(0, state.lipids.length - 1)
    .reduce(
      (sum, lipid, lipidIndex) => sum + (lipidIndex === index ? 0 : lipid.molPercent),
      0
    );
  const maxForRow = Math.max(0, 100 - otherEditableSum);
  state.lipids[index].molPercent = clamp(Number.isFinite(requestedValue) ? requestedValue : 0, 0, maxForRow);
  balanceComposition();
  renderAll();
}

function addLipid() {
  const label = `Lipid ${state.lipids.length + 1}`;
  state.lipids.push({
    id: nextLipidId++,
    name: label,
    molPercent: 0,
    areaNm2: state.lipids[0]?.areaNm2 || 0.65,
    presetId: "custom",
  });
  balanceComposition();
  renderAll();
}

function removeLipid(id) {
  if (state.lipids.length === 1) {
    return;
  }
  state.lipids = state.lipids.filter((lipid) => lipid.id !== id);
  if (!state.lipids.some((lipid) => lipid.id === state.selectedLipidId)) {
    state.selectedLipidId = state.lipids[0].id;
  }
  balanceComposition();
  renderAll();
}

function computeModel() {
  const outerRadiusNm = state.outerDiameterNm / 2;
  const innerRadiusNm = Math.max(0, outerRadiusNm - state.bilayerThicknessNm);
  const averageAreaNm2 = state.lipids.reduce(
    (sum, lipid) => sum + (lipid.molPercent / 100) * lipid.areaNm2,
    0
  );
  const outerLeafletCount = averageAreaNm2 > 0 ? sphereAreaNm2(outerRadiusNm) / averageAreaNm2 : 0;
  const innerLeafletCount =
    averageAreaNm2 > 0 && innerRadiusNm > 0 ? sphereAreaNm2(innerRadiusNm) / averageAreaNm2 : 0;
  const totalLeafletCount = outerLeafletCount + innerLeafletCount;
  const perLipid = state.lipids.map((lipid) => {
    const fraction = lipid.molPercent / 100;
    return {
      ...lipid,
      outerCount: outerLeafletCount * fraction,
      innerCount: innerLeafletCount * fraction,
      totalCount: totalLeafletCount * fraction,
    };
  });

  return {
    outerRadiusNm,
    innerRadiusNm,
    averageAreaNm2,
    outerLeafletCount,
    innerLeafletCount,
    totalLeafletCount,
    totalSlotsRounded: Math.max(0, Math.round(totalLeafletCount)),
    perLipid,
  };
}

function allocateSamples(total, items) {
  if (total <= 0 || !items.length) {
    return items.map((item) => ({ ...item, sampleCount: 0 }));
  }

  const withBase = items.map((item) => {
    const exact = total * (item.molPercent / 100);
    return {
      ...item,
      exact,
      sampleCount: Math.floor(exact),
      remainder: exact - Math.floor(exact),
    };
  });

  let assigned = withBase.reduce((sum, item) => sum + item.sampleCount, 0);
  const ranked = [...withBase].sort((a, b) => b.remainder - a.remainder);
  let cursor = 0;
  while (assigned < total && ranked.length) {
    ranked[cursor % ranked.length].sampleCount += 1;
    assigned += 1;
    cursor += 1;
  }
  return withBase;
}

function paletteForIndex(index) {
  return LIPID_PALETTE[index % LIPID_PALETTE.length];
}

function buildLeafletSamples(perLipid, totalSamples) {
  const allocated = allocateSamples(totalSamples, perLipid);
  const points = [];
  allocated.forEach((lipid, index) => {
    const palette = paletteForIndex(index);
    for (let count = 0; count < lipid.sampleCount; count += 1) {
      points.push({
        point: randomPointOnSphere(),
        lipidId: lipid.id,
        name: lipid.name,
        front: palette.front,
        back: palette.back,
      });
    }
  });
  return points;
}

function buildVisualization(model) {
  const outerSamples = buildLeafletSamples(
    model.perLipid,
    clamp(Math.round(Math.min(260, Math.max(70, model.outerLeafletCount / 45))), 70, 260)
  );
  const innerSamples = buildLeafletSamples(
    model.perLipid,
    clamp(Math.round(Math.min(190, Math.max(40, model.innerLeafletCount / 60))), 40, 190)
  );

  return {
    outerPoints: outerSamples,
    innerPoints: innerSamples,
    legend: model.perLipid.map((lipid, index) => ({
      id: lipid.id,
      name: lipid.name,
      molPercent: lipid.molPercent,
      color: paletteForIndex(index).front,
    })),
  };
}

function logGamma(z) {
  const coefficients = [
    676.5203681218851,
    -1259.1392167224028,
    771.3234287776531,
    -176.6150291621406,
    12.507343278686905,
    -0.13857109526572012,
    9.984369578019572e-6,
    1.5056327351493116e-7,
  ];

  if (z < 0.5) {
    return Math.log(Math.PI) - Math.log(Math.sin(Math.PI * z)) - logGamma(1 - z);
  }

  let x = 0.9999999999998099;
  let adjusted = z - 1;
  coefficients.forEach((coefficient, index) => {
    x += coefficient / (adjusted + index + 1);
  });
  const t = adjusted + coefficients.length - 0.5;
  return (
    0.5 * Math.log(2 * Math.PI) +
    (adjusted + 0.5) * Math.log(t) -
    t +
    Math.log(x)
  );
}

function exactBinomialProbability(n, k, p) {
  if (p < 0 || p > 1 || k < 0 || k > n) {
    return 0;
  }
  if (p === 0) {
    return k === 0 ? 1 : 0;
  }
  if (p === 1) {
    return k === n ? 1 : 0;
  }
  const logProb =
    logGamma(n + 1) -
    logGamma(k + 1) -
    logGamma(n - k + 1) +
    k * Math.log(p) +
    (n - k) * Math.log(1 - p);
  return Math.exp(logProb);
}

function probabilityWithinRange(n, p, minMolPercent, maxMolPercent) {
  if (n <= 0) {
    return 0;
  }
  const minCount = clamp(Math.ceil((minMolPercent / 100) * n), 0, n);
  const maxCount = clamp(Math.floor((maxMolPercent / 100) * n), 0, n);
  let total = 0;
  for (let count = minCount; count <= maxCount; count += 1) {
    total += exactBinomialProbability(n, count, p);
  }
  return total;
}

function buildDistribution(model) {
  const selected =
    model.perLipid.find((lipid) => lipid.id === state.selectedLipidId) || model.perLipid[0];
  const selectedIndex = selected ? model.perLipid.findIndex((lipid) => lipid.id === selected.id) : -1;
  const selectedPalette = selectedIndex >= 0 ? paletteForIndex(selectedIndex) : paletteForIndex(0);
  const n = model.totalSlotsRounded;
  const p = selected ? selected.molPercent / 100 : 0;
  const meanMolPercent = p * 100;
  const sdMolPercent = n > 0 ? Math.sqrt((p * (1 - p)) / n) * 100 : 0;
  const range68 = [
    clamp(meanMolPercent - sdMolPercent, 0, 100),
    clamp(meanMolPercent + sdMolPercent, 0, 100),
  ];
  const range95 = [
    clamp(meanMolPercent - 1.96 * sdMolPercent, 0, 100),
    clamp(meanMolPercent + 1.96 * sdMolPercent, 0, 100),
  ];

  if (!selected || n <= 0) {
    return {
      selected,
      n,
      meanMolPercent,
      sdMolPercent,
      range68,
      range95,
      points: [],
      color: selectedPalette.front,
      tint: selectedPalette.back,
      exactText: "n/a",
      halfTolerance: 0,
      oneTolerance: 0,
      note: "No particle lipid slots are currently available for the composition model.",
    };
  }

  if (p === 0 || p === 1) {
    return {
      selected,
      n,
      meanMolPercent,
      sdMolPercent,
      range68,
      range95,
      points: [{ count: Math.round(n * p), x: meanMolPercent, y: 1 }],
      color: selectedPalette.front,
      tint: selectedPalette.back,
      exactText: "100.00%",
      halfTolerance: 1,
      oneTolerance: 1,
      note: "With 0 or 100 mol%, the selected lipid has no composition spread in the ideal random-mixing model.",
    };
  }

  const meanCount = n * p;
  const sigmaCount = Math.max(1, Math.sqrt(n * p * (1 - p)));
  const minCount = clamp(Math.floor(meanCount - 6 * sigmaCount), 0, n);
  const maxCount = clamp(Math.ceil(meanCount + 6 * sigmaCount), 0, n);
  const points = [];
  for (let count = minCount; count <= maxCount; count += 1) {
    const probability = exactBinomialProbability(n, count, p);
    points.push({
      count,
      x: (100 * count) / n,
      y: probability,
    });
  }

  const roundedMeanCount = Math.round(meanCount);
  const exactAchievable = Math.abs(meanCount - roundedMeanCount) < 1e-9;
  let exactText = "0.00%";
  let note = "";
  if (exactAchievable) {
    exactText = formatPercent(exactBinomialProbability(n, roundedMeanCount, p), 4);
    note =
      `Exactly ${formatMolPercent(meanMolPercent)} corresponds to ${formatCount(roundedMeanCount)} of ` +
      `${formatCount(n)} total lipid slots in the idealized model.`;
  } else {
    const lowerCount = Math.floor(meanCount);
    const upperCount = Math.ceil(meanCount);
    const lowerMol = (100 * lowerCount) / n;
    const upperMol = (100 * upperCount) / n;
    const stepMolPercent = 100 / n;
    const discreteDecimals = Math.min(
      6,
      Math.max(3, Math.ceil(-Math.log10(Math.max(stepMolPercent, 1e-9))) + 1)
    );
    const lowerText = formatMolPercent(lowerMol, discreteDecimals);
    const upperText = formatMolPercent(upperMol, discreteDecimals);

    if (stepMolPercent < 0.001) {
      exactText = "within display precision";
      note =
        `Exactly ${formatMolPercent(meanMolPercent)} is not an integer lipid count for ${formatCount(n)} total lipid slots, ` +
        `but one lipid changes the composition by only ${formatNumber(stepMolPercent, Math.min(6, Math.max(4, discreteDecimals)))} mol%. ` +
        `The nearest achievable states are ${formatCount(lowerCount)} or ${formatCount(upperCount)} lipids ` +
        `(${lowerText} and ${upperText}), which are effectively identical at the displayed scale.`;
    } else {
      exactText = "not exactly possible";
      note =
        `Exactly ${formatMolPercent(meanMolPercent)} is not achievable for ${formatCount(n)} total lipid slots because it would require a fractional lipid count. ` +
        `The nearest discrete states are ${formatCount(lowerCount)} or ${formatCount(upperCount)} lipids ` +
        `(${lowerText} and ${upperText}).`;
    }
  }

  return {
    selected,
    n,
    meanMolPercent,
    sdMolPercent,
    range68,
    range95,
    points,
    color: selectedPalette.front,
    tint: selectedPalette.back,
    exactText,
    halfTolerance: probabilityWithinRange(n, p, meanMolPercent - 0.5, meanMolPercent + 0.5),
    oneTolerance: probabilityWithinRange(n, p, meanMolPercent - 1.0, meanMolPercent + 1.0),
    note,
  };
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

function drawDistribution(distribution) {
  const canvas = $("distribution-canvas");
  const ctx = resizeCanvasForDpr(canvas);
  const width = canvas.clientWidth;
  const height = canvas.clientHeight;
  const pad = { top: 16, right: 18, bottom: 32, left: 54 };
  const plotWidth = width - pad.left - pad.right;
  const plotHeight = height - pad.top - pad.bottom;

  ctx.clearRect(0, 0, width, height);

  if (!distribution.points.length) {
    ctx.fillStyle = "rgba(93, 100, 116, 0.9)";
    ctx.font = "14px Avenir Next, Segoe UI, sans-serif";
    ctx.fillText("No distribution to draw for the current settings.", pad.left, pad.top + 22);
    return;
  }

  const xMin = Math.max(0, distribution.range95[0] - Math.max(0.6, distribution.sdMolPercent * 1.5));
  const xMax = Math.min(100, distribution.range95[1] + Math.max(0.6, distribution.sdMolPercent * 1.5));
  const yMax = Math.max(...distribution.points.map((point) => point.y)) * 1.15;
  const xToCanvas = (value) => pad.left + ((value - xMin) / Math.max(1e-9, xMax - xMin)) * plotWidth;
  const yToCanvas = (value) => pad.top + plotHeight - (value / yMax) * plotHeight;

  ctx.fillStyle = distribution.tint || "rgba(124, 152, 133, 0.12)";
  ctx.fillRect(
    xToCanvas(distribution.range68[0]),
    pad.top,
    xToCanvas(distribution.range68[1]) - xToCanvas(distribution.range68[0]),
    plotHeight
  );

  ctx.strokeStyle = "rgba(31, 35, 48, 0.08)";
  ctx.lineWidth = 1;
  for (let step = 0; step <= 4; step += 1) {
    const fraction = step / 4;
    const y = pad.top + plotHeight - fraction * plotHeight;
    ctx.beginPath();
    ctx.moveTo(pad.left, y);
    ctx.lineTo(width - pad.right, y);
    ctx.stroke();
  }

  ctx.strokeStyle = "rgba(31, 35, 48, 0.28)";
  ctx.beginPath();
  ctx.moveTo(pad.left, pad.top);
  ctx.lineTo(pad.left, pad.top + plotHeight);
  ctx.lineTo(width - pad.right, pad.top + plotHeight);
  ctx.stroke();

  ctx.beginPath();
  distribution.points.forEach((point, index) => {
    const x = xToCanvas(point.x);
    const y = yToCanvas(point.y);
    if (index === 0) {
      ctx.moveTo(x, y);
    } else {
      ctx.lineTo(x, y);
    }
  });
  ctx.strokeStyle = distribution.color || "#246a73";
  ctx.lineWidth = 2.6;
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  ctx.stroke();

  ctx.save();
  ctx.setLineDash([6, 5]);
  ctx.strokeStyle = "rgba(221, 110, 66, 0.86)";
  ctx.beginPath();
  ctx.moveTo(xToCanvas(distribution.meanMolPercent), pad.top);
  ctx.lineTo(xToCanvas(distribution.meanMolPercent), pad.top + plotHeight);
  ctx.stroke();
  ctx.restore();

  ctx.fillStyle = "rgba(93, 100, 116, 0.82)";
  ctx.font = "12px Avenir Next, Segoe UI, sans-serif";
  ctx.textAlign = "center";
  ctx.fillText(formatMolPercent(xMin, 1), pad.left, pad.top + plotHeight + 12);
  ctx.fillText(formatMolPercent(distribution.meanMolPercent, 1), xToCanvas(distribution.meanMolPercent), pad.top + 2);
  ctx.fillText(formatMolPercent(xMax, 1), width - pad.right, pad.top + plotHeight + 12);

  ctx.textAlign = "right";
  ctx.textBaseline = "middle";
  for (let step = 0; step <= 4; step += 1) {
    const fraction = step / 4;
    const value = fraction * yMax;
    const y = pad.top + plotHeight - fraction * plotHeight;
    ctx.fillText(formatPercent(value, value < 0.01 ? 3 : 2), pad.left - 8, y);
  }
}

function syncDistributionSelect() {
  const select = $("distribution-lipid");
  const existingValue = String(state.selectedLipidId);
  select.replaceChildren();
  state.lipids.forEach((lipid) => {
    const option = document.createElement("option");
    option.value = String(lipid.id);
    option.textContent = lipid.name;
    select.append(option);
  });
  if (state.lipids.some((lipid) => String(lipid.id) === existingValue)) {
    select.value = existingValue;
  } else {
    select.value = String(state.lipids[0].id);
    state.selectedLipidId = state.lipids[0].id;
  }
}

function renderRows(model) {
  const tbody = $("lipid-rows");
  tbody.replaceChildren();
  const lastIndex = state.lipids.length - 1;

  model.perLipid.forEach((lipid, index) => {
    const row = document.createElement("tr");
    const palette = paletteForIndex(index);
    const balanceRow = state.lipids.length === 1 || index === lastIndex;
    const selected = lipid.id === state.selectedLipidId;
    const currentPreset = getPresetById(lipid.presetId);

    row.className = "lipid-row";
    row.style.setProperty("--row-accent", palette.front);
    row.style.setProperty("--row-tint", palette.back);
    row.innerHTML = `
      <td class="color-cell"></td>
      <td></td>
      <td></td>
      <td></td>
      <td></td>
      <td><strong>${formatCount(lipid.outerCount)}</strong></td>
      <td><strong>${formatCount(lipid.innerCount)}</strong></td>
      <td><strong>${formatCount(lipid.totalCount)}</strong></td>
      <td class="row-actions"></td>
    `;

    const colorCell = row.children[0];
    const selectCell = row.children[1];
    const nameCell = row.children[2];
    const molCell = row.children[3];
    const areaCell = row.children[4];
    const actionCell = row.children[8];

    const colorChip = document.createElement("span");
    colorChip.className = "color-chip";
    colorChip.style.background = palette.front;
    colorChip.title = `${lipid.name} color reference`;
    colorCell.append(colorChip);

    const selectButton = document.createElement("button");
    selectButton.type = "button";
    selectButton.className = `select-pill${selected ? " active" : ""}`;
    selectButton.textContent = selected ? "Shown" : "Show";
    selectButton.addEventListener("click", () => {
      state.selectedLipidId = lipid.id;
      renderAll();
    });
    selectCell.append(selectButton);

    const nameInput = document.createElement("input");
    nameInput.type = "text";
    nameInput.value = lipid.name;
    nameInput.addEventListener("change", () => {
      const match = state.lipids.find((item) => item.id === lipid.id);
      if (match) {
        match.name = nameInput.value || `Lipid ${index + 1}`;
      }
      renderAll();
      });
    nameCell.append(nameInput);

    if (balanceRow) {
      const balance = document.createElement("span");
      balance.className = "balance-pill";
      balance.textContent = `${formatNumber(lipid.molPercent, 2)} mol%`;
      molCell.append(balance);
    } else {
      const molInput = document.createElement("input");
      molInput.type = "number";
      molInput.min = "0";
      molInput.max = "100";
      molInput.step = "0.1";
      molInput.value = lipid.molPercent;
      molInput.addEventListener("change", () => {
        setMolPercent(index, parseFloat(molInput.value));
      });
      molCell.append(molInput);
    }

    const areaStack = document.createElement("div");
    areaStack.className = "area-stack";

    const presetSelect = document.createElement("select");
    groupedPresets().forEach((groupEntry) => {
      const optgroup = document.createElement("optgroup");
      optgroup.label = groupEntry.group;
      groupEntry.presets.forEach((preset) => {
        const option = document.createElement("option");
        option.value = preset.id;
        option.textContent = preset.label;
        optgroup.append(option);
      });
      presetSelect.append(optgroup);
    });
    presetSelect.value = currentPreset.id;
    presetSelect.addEventListener("change", () => {
      const match = state.lipids.find((item) => item.id === lipid.id);
      if (!match) {
        return;
      }
      const previousPreset = getPresetById(match.presetId);
      const nextPreset = getPresetById(presetSelect.value);
      const rename = shouldAutoRename(match.name, previousPreset, index);
      match.presetId = nextPreset.id;
      if (Number.isFinite(nextPreset.areaNm2)) {
        match.areaNm2 = nextPreset.areaNm2;
      }
      if (rename && nextPreset.id !== "custom") {
        match.name = nextPreset.shortLabel;
      }
      renderAll();
    });
    areaStack.append(presetSelect);

    const areaInputRow = document.createElement("div");
    areaInputRow.className = "area-input-row";
    const areaInput = document.createElement("input");
    areaInput.type = "number";
    areaInput.min = "0.2";
    areaInput.max = "2";
    areaInput.step = "0.01";
    areaInput.value = lipid.areaNm2;
    areaInput.addEventListener("change", () => {
      const match = state.lipids.find((item) => item.id === lipid.id);
      if (match) {
        match.areaNm2 = clamp(parseFloat(areaInput.value) || 0.65, 0.2, 2);
      }
      renderAll();
    });
    const areaUnit = document.createElement("span");
    areaUnit.className = "unit";
    areaUnit.textContent = "nm^2";
    areaInputRow.append(areaInput, areaUnit);
    areaStack.append(areaInputRow);

    const sourceNote = document.createElement("p");
    sourceNote.className = "small-text area-source";
    if (currentPreset.id === "custom") {
      sourceNote.textContent = "Manual value. Choose a literature lipid preset to prefill this field.";
    } else {
      sourceNote.textContent = `${currentPreset.note} Source: ${currentPreset.sourceLabel}.`;
      sourceNote.title = currentPreset.citationUrl;
    }
    areaStack.append(sourceNote);
    areaCell.append(areaStack);

    const removeButton = document.createElement("button");
    removeButton.type = "button";
    removeButton.className = "mini-button";
    removeButton.textContent = "Remove";
    removeButton.disabled = state.lipids.length === 1;
    removeButton.addEventListener("click", () => removeLipid(lipid.id));
    actionCell.append(removeButton);

    tbody.append(row);
  });
}

function renderLegend(visualization) {
  const legend = $("vesicle-legend");
  legend.replaceChildren();
  visualization.legend.forEach((item) => {
    const entry = document.createElement("span");
    entry.className = "legend-item";
    const dot = document.createElement("span");
    dot.className = "legend-dot";
    dot.style.background = item.color;
    const label = document.createElement("span");
    label.textContent = `${item.name} (${formatNumber(item.molPercent, 1)} mol%)`;
    entry.append(dot, label);
    legend.append(entry);
  });
}

function renderPresetNote() {
  const note = $("preset-note");
  const activePresetIds = [...new Set(state.lipids.map((lipid) => lipid.presetId).filter((id) => id !== "custom"))];
  if (!activePresetIds.length) {
    note.innerHTML =
      'Literature presets are optional. They prefill approximate single-component fluid-bilayer area-per-lipid values and stay editable. Main sources used here are <a href="https://pmc.ncbi.nlm.nih.gov/articles/PMC2174160/" target="_blank" rel="noreferrer">Mathai et al. 2008</a> and <a href="https://pmc.ncbi.nlm.nih.gov/articles/PMC1459514/" target="_blank" rel="noreferrer">Kucerka et al. 2006</a>.';
    return;
  }

  const fragments = activePresetIds.map((presetId) => {
    const preset = getPresetById(presetId);
    return `${preset.shortLabel} ${formatNumber(preset.areaNm2, 3)} nm^2 (<a href="${preset.citationUrl}" target="_blank" rel="noreferrer">${preset.sourceLabel}</a>)`;
  });

  note.innerHTML =
    `Literature presets in use: ${fragments.join("; ")}. These values are approximate and depend on temperature, hydration, and phase state, so the numeric field remains editable.`;
}

function downloadDistributionCsv() {
  const model = computeModel();
  const distribution = buildDistribution(model);
  if (!distribution.selected || !distribution.points.length) {
    return;
  }

  const selectedPreset = getPresetById(distribution.selected.presetId);
  const rows = [
    [
      "selected_lipid",
      "preset",
      "outer_diameter_nm",
      "bilayer_thickness_nm",
      "total_lipid_slots",
      "count_of_selected_lipid",
      "mol_percent",
      "probability_fraction",
      "probability_percent",
    ].join(","),
  ];

  distribution.points.forEach((point) => {
    rows.push(
      [
        csvEscape(distribution.selected.name),
        csvEscape(selectedPreset.label),
        state.outerDiameterNm,
        state.bilayerThicknessNm,
        distribution.n,
        point.count,
        point.x.toFixed(6),
        point.y.toExponential(8),
        (point.y * 100).toFixed(8),
      ].join(",")
    );
  });

  const blob = new Blob([rows.join("\n")], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `nanoscale-lipid-distribution-${slugify(distribution.selected.name)}-${Math.round(state.outerDiameterNm)}nm.csv`;
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 0);
}

function startAnimationLoop() {
  if (animationFrameId !== null) {
    return;
  }

  function frame(timestampMs) {
    if (lastVisualization?.visualization && lastVisualization?.model) {
      drawVesicleFrame(lastVisualization.visualization, lastVisualization.model, timestampMs);
    }
    animationFrameId = window.requestAnimationFrame(frame);
  }

  animationFrameId = window.requestAnimationFrame(frame);
}

function renderAll() {
  balanceComposition();
  syncDistributionSelect();
  const model = computeModel();
  const distribution = buildDistribution(model);
  const visualization = buildVisualization(model);
  lastVisualization = { model, visualization };

  $("avg-area").textContent = `${formatNumber(model.averageAreaNm2, 3)} nm^2`;
  $("outer-total").textContent = formatCount(model.outerLeafletCount);
  $("inner-total").textContent = formatCount(model.innerLeafletCount);
  $("grand-total").textContent = formatCount(model.totalLeafletCount);

  $("geometry-note").textContent =
    model.innerRadiusNm > 0
      ? `Outer leaflet uses an outer radius of ${formatNumber(model.outerRadiusNm, 1)} nm, while inner leaflet counts are estimated from an inner radius of ${formatNumber(model.innerRadiusNm, 1)} nm after subtracting bilayer thickness.`
      : "The chosen bilayer thickness collapses the inner leaflet radius to zero or below, so only the outer leaflet remains geometrically valid.";

  renderRows(model);
  renderPresetNote();
  renderLegend(visualization);
  $("vesicle-note").textContent =
    `The vesicle view shows sampled outer and inner leaflet headgroups with matched composition on both leaflets. This is a visual subset, not a full molecule census of ${formatCount(model.totalLeafletCount)} total headgroups.`;
  drawVesicleFrame(visualization, model);

  $("distribution-pill").textContent = distribution.selected
    ? `Ideal random mixing for ${distribution.selected.name}`
    : "Ideal random mixing";
  $("dist-mean").textContent = formatMolPercent(distribution.meanMolPercent);
  $("dist-sd").textContent = formatMolPercent(distribution.sdMolPercent, 3);
  $("dist-range-68").textContent = `${formatNumber(distribution.range68[0], 2)}-${formatNumber(distribution.range68[1], 2)} mol%`;
  $("dist-range-95").textContent = `${formatNumber(distribution.range95[0], 2)}-${formatNumber(distribution.range95[1], 2)} mol%`;
  $("dist-slots").textContent = formatCount(distribution.n);
  $("dist-exact").textContent = distribution.exactText;
  $("dist-half").textContent = formatPercent(distribution.halfTolerance, 3);
  $("dist-one").textContent = formatPercent(distribution.oneTolerance, 3);
  $("distribution-note").textContent = `${distribution.note} The CSV export contains the discrete probability points used for the current plot.`;

  drawDistribution(distribution);
}

function init() {
  bindPair("outer-diameter", "outer-diameter-number", (value) => {
    state.outerDiameterNm = clamp(Number.isFinite(value) ? value : 100, 20, 500);
    renderAll();
  });

  bindPair("bilayer-thickness", "bilayer-thickness-number", (value) => {
    state.bilayerThicknessNm = clamp(Number.isFinite(value) ? value : 4.2, 2.5, 7);
    renderAll();
  });

  $("distribution-lipid").addEventListener("change", () => {
    state.selectedLipidId = parseInt($("distribution-lipid").value, 10);
    renderAll();
  });

  $("add-lipid").addEventListener("click", addLipid);
  $("download-distribution").addEventListener("click", downloadDistributionCsv);

  renderAll();
  startAnimationLoop();

  window.addEventListener("resize", renderAll);
}

init();
