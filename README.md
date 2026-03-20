# Vesicle Surface Explorer

This is a small, no-dependency EV crowding toolkit for approximating when EV staining becomes geometry-limited rather than biology-limited.

It is designed for exactly the concern you described:

- a 50-150 nm vesicle has only limited surface area
- bulky probes can compete with each other even when epitopes are present
- tightly packed fluorophores can move into the distance range where self-quenching or FRET-like crosstalk becomes plausible

The model is intentionally simple. It is not a full physical chemistry simulation, but it is useful for order-of-magnitude reasoning and for stress-testing experimental designs.

## Two Ways To Use It

### 1. Interactive slider app

Open [index.html](/Users/rgross/Documents/ev_surface_crowding_model/index.html) directly in a browser, or serve the folder locally:

```bash
cd /Users/rgross/Documents/ev_surface_crowding_model
python3 -m http.server 8000
```

Then open `http://localhost:8000`.

The app gives you:

- a particle-size slider
- ligand abundance and accessibility sliders, with a logarithmic ligand-count slider that can cover both protein-like and lipid-like regimes
- a ligand abundance mode that can use either total ligands per particle or lipid `mol%`
- target-class modes for protein targets, glycolipid targets, and bulk membrane dyes
- a surface-distribution mode that can treat the ligand field as uniform or clustered
- ligand footprint estimation from manual input, molecular weight, or uploaded PDB file
- probe footprint estimation with the same options, including common antibody presets
- fluorophore offset, fluorophores-per-probe, and proximity-threshold controls
- particle concentration and probe molarity inputs so the app can estimate whether bulk probe supply is actually limiting
- a binding-active fraction input to reduce the effective ligand pool before geometry is evaluated
- an effective probe-availability factor to reduce the usable probe pool after off-target losses or adsorption are considered
- a center vesicle rendering that shows sampled ligands and bound probes on the particle surface
- a fast live preview model for immediate slider response
- an on-demand `Compute (MC)` button with a repeat control and progress indicator
- an experimental-anchor panel that compares the current scenario against published EV and membrane-labeling regimes
- a switchable parameter-sweep view that holds all other settings fixed and varies one selected axis, such as probe concentration or particle size
- a `How does this work?` button that opens a compact flowchart for the full software workflow

The browser app now updates immediately with a fast preview estimate when you change an input.
When you want the slower discrete random-on-sphere result for the exact current scenario, press `Compute (MC)`.
For very dense lipid-like fields, the Monte Carlo path still switches internally to a surface-saturation shortcut rather than literally enumerating every ligand molecule.
The sweep plots stay on the fast preview path so they remain responsive during exploration.

The browser model now also includes:

- an automatic curvature correction that expands the effective bound-complex exclusion footprint on smaller EVs
- a simple clustered-target penalty so non-uniform ligand distributions no longer get treated as fully uniform upper bounds
- target-class-aware proximity logic so membrane dyes are interpreted differently from antibody-labeled protein targets

### 2. CLI Monte Carlo model

Use [ev_surface_model.py](/Users/rgross/Documents/ev_surface_crowding_model/ev_surface_model.py) when you want the slower but more explicit random-on-sphere simulation.

## What The App And CLI Model

For each vesicle, the script estimates:

- total and accessible surface area
- the maximum number of probes that can bind if steric exclusion matters
- how many ligands remain bindable after probe-probe competition on the same EV
- approximate surface occupancy by probe exclusion caps
- nearest-neighbor fluorophore distances after binding
- how many probes end up with another fluorophore inside a user-defined proximity threshold

The CLI simulation uses a Monte Carlo placement of ligands on a spherical surface and a greedy steric binding rule:

- ligands are placed randomly on the accessible membrane surface
- probes bind only if their exclusion footprint does not overlap an already bound probe
- fluorophore proximity is evaluated from the 3D positions of probe-associated fluorophore centroids

The browser app uses two linked paths:

- a fast preview model that uses effective surface coverage, footprint packing, stoichiometry ceilings, and fluorophore shell density
- an optional browser-side Monte Carlo refinement that places ligands discretely on the spherical EV and accepts probes only if their exclusion footprints do not overlap
- repeated Monte Carlo runs are averaged to estimate retained binding and nearest-neighbor spacing for the current scenario

For very dense lipid-like ligand fields, the browser app switches the Monte Carlo refinement internally to a surface-saturation approximation rather than literally enumerating every ligand molecule.

The browser app also compares three separate ceilings in parallel:

- accessible ligand supply per particle
- geometric packaging on the vesicle surface
- probes available per particle from the assay concentration ratio

It keeps those ceilings separate, shows the geometry-only ceiling and the probe-supply ceiling explicitly, and then reports the effective final ceiling as the minimum of the relevant constraints.

Two extra correction layers are now exposed in the browser app:

- `binding-active fraction`: a first-pass equilibrium / staining-efficiency correction that reduces the ligand pool before geometric packing is evaluated
- `effective probe availability`: a first-pass correction for probe lost to off-target particles, adsorption, or inactive fraction before per-particle probe supply is estimated

The browser app also surfaces three literature-facing benchmarks:

- `protein crowding`: compared against model-membrane evidence that crowding rises continuously with coverage, with clear crowding-driven effects reported around ~20% coverage and high-crowding behavior by about ~30%
- `plasma-EV context`: area-scaled from single-EV studies reporting about 16-28 detected tetraspanins on roughly 85-94 nm plasma EVs
- `dye / quenching check`: for membrane-dye-like labels, compared against reported self-quenching of membrane-linked Texas Red in the ~2-7 mol% regime

## Why These Metrics Are Reasonable

The literature does not yet give a universal "crowding threshold" for EV flow cytometry, but several papers point to the same practical constraints:

- EV multiplexing is limited by small surface area and steric hindrance rather than optics alone.
- Single-vesicle studies routinely find only tens of tetraspanin molecules on ~85-95 nm EVs.
- Membrane-bound crowding effects scale with membrane coverage.
- FRET/self-quenching becomes relevant when fluorophores are pushed into nanometer-scale proximity.

## Literature Anchors

Primary papers that informed the model:

1. Lennon et al., 2023, *Journal of Extracellular Vesicles*.
   - SEVEN/qSMLM on plasma EVs measured average diameters of 85-94 nm with roughly 21-28 detected tetraspanin molecules per EV.
   - Link: [PMC](https://pmc.ncbi.nlm.nih.gov/articles/PMC10329735/)

2. Mizenko et al., 2021, *Journal of Nanobiotechnology*.
   - Single-EV tetraspanins are unevenly distributed, and multiplexed detection can bias apparent marker expression.
   - Link: [PubMed](https://pubmed.ncbi.nlm.nih.gov/34419056/)

3. Houser et al., 2016, *Soft Matter*.
   - Membrane-bound protein diffusivity fell approximately linearly with increasing membrane coverage, consistent with steric crowding being governed mainly by coverage.
   - Link: [PubMed](https://pubmed.ncbi.nlm.nih.gov/26751985/)

4. Snead et al., 2017, *PNAS*.
   - On 100 nm vesicles, low membrane coverage left donor lifetime largely unchanged, while high membrane coverage shortened lifetime because donor-acceptor spacing became small enough for FRET.
   - Link: [PMC](https://pmc.ncbi.nlm.nih.gov/articles/PMC5402459/)

5. Meredith et al., 2023, *J. Phys. Chem. B*.
   - Membrane-incorporated Texas Red self-quenched strongly when local concentration reached about 2-7 mol%, with fluorescence intensity falling to about 10% at the high end.
   - Link: [PubMed](https://pubmed.ncbi.nlm.nih.gov/36802586/)

6. Deka et al., 1996, *Cytometry*.
   - FITC-conjugated antibodies showed self-quenching at high fluorophore loading and high surface labeling density.
   - Link: [PubMed](https://pubmed.ncbi.nlm.nih.gov/8914824/)

7. Gankema et al., 2022, *Cytometry A*.
   - For CD61-positive platelet EVs, different fluorophores produced different apparent counts mainly through brightness/detection effects; the authors argued steric hindrance and quenching were negligible in that specific assay.
   - Link: [PubMed](https://pubmed.ncbi.nlm.nih.gov/35707999/)

## Interpreting The Inputs

### `probe_exclusion_diameter_nm`

This is the most important parameter.

Use it as an **effective footprint**, not a crystallographic diameter.

It should absorb:

- probe size
- conjugated fluorophore bulk
- linker/orientation uncertainty
- the steric halo needed to stop a second probe from binding very close by

Reasonable starting guesses:

- nanobody / very small affinity reagent: `4-6 nm`
- Fab-like reagent: `6-8 nm`
- IgG-like reagent: `10-14 nm`
- bulky IgG-fluorophore constructs or bright protein fluorophores: `15-25 nm`

These are heuristic starting values, not fixed truths.

### Interactive footprint estimation

The browser app adds two convenience estimators that feed the active footprint sliders:

- molecular weight to equivalent globular diameter, using a standard protein-density assumption
- uploaded PDB file to bounding-box dimensions and a footprint estimate from the two largest spans

For antibodies, the preset values are more useful than raw MW alone because IgG is not well approximated by a compact sphere.

### Lipid-like ligands

If the ligand is a lipid rather than a protein, the biologically relevant regime is often very different:

- ligand counts can rise into the tens of thousands per particle
- ligand supply usually stops being the bottleneck
- probe footprint and fluorophore density become the dominant constraints

The browser app therefore includes lipid-like presets and a logarithmic ligand-count slider so those dense regimes are still explorable without breaking the UI.

If you switch the ligand abundance input to lipid `mol%`, the browser app estimates ligand count from basic outer-leaflet geometry:

- outer leaflet lipids `~ outer surface area / lipid area per molecule`
- target lipids `~ mol% * outer leaflet lipids`
- accessible target lipids `~ target lipids * accessible surface fraction`

### Clustered vs uniform targets

The browser model can now treat the ligand field as either:

- `uniform / optimistic`: ligands are spread evenly across the accessible EV surface
- `mild clustering` or `strong clustering`: part of the ligand pool is concentrated into a smaller membrane domain

This is intentionally simple, but it matters. For clustered targets such as tetraspanin-enriched microdomains, the uniform case should be interpreted as an optimistic upper bound on how many probes can fit.

### Bulk probe supply

The assay-stoichiometry panel estimates available probes per particle from:

- particle concentration in `particles/mL`
- probe concentration in `nM`

Because both are defined in the same mixture, the volume term cancels, so the app can compare probe availability directly against the per-particle geometry ceiling.

The same panel now also includes:

- `binding-active fraction`, which reduces the ligand pool before packing is evaluated
- `effective probe availability`, which reduces the usable probe pool before per-particle probe supply is calculated

### `fluorophore_offset_nm`

Distance from the membrane surface to the fluorophore centroid.

You can use:

- `2-4 nm` for compact membrane dyes or short labels
- `6-10 nm` for many antibody-conjugated small-molecule dyes
- `10-20 nm` for bulkier conjugates or longer effective reach

### `proximity_threshold_nm`

A practical "risk distance" for quenching / FRET-like crosstalk.

If you know the donor-acceptor Forster radius for your pair, use that.
If you do not, `5-7 nm` is a reasonable first-pass screening threshold.

## What Is Still Simplified

The updated browser model still does not explicitly resolve:

- full antibody-antigen binding kinetics or true `Kd`-based occupancy
- detailed glycocalyx structure, although the steric buffer and accessible surface settings can partially absorb it
- non-spherical or deformable EV geometry
- explicit spectral spillover, detector non-linearity, or background-limited detection

## Quick Start

Interactive app:

```bash
cd /Users/rgross/Documents/ev_surface_crowding_model
python3 -m http.server 8000
```

Then open `http://localhost:8000` and use the sliders in [index.html](/Users/rgross/Documents/ev_surface_crowding_model/index.html).

Single species from the command line:

```bash
python3 ev_surface_model.py single \
  --name CD9-IgG-AF647 \
  --vesicle-diameter-nm 100 \
  --ligands-per-vesicle 25 \
  --probe-exclusion-diameter-nm 12 \
  --fluorophore-offset-nm 8 \
  --proximity-threshold-nm 6
```

Multi-species from JSON:

```bash
python3 ev_surface_model.py config examples/multiplex_100nm.json
```

Dense membrane-dye-like case:

```bash
python3 ev_surface_model.py config examples/dense_dye_100nm.json
```

JSON output:

```bash
python3 ev_surface_model.py config examples/multiplex_100nm.json --json-output
```

## Example Config Schema

```json
{
  "vesicle_diameter_nm": 100,
  "surface_accessible_fraction": 1.0,
  "proximity_threshold_nm": 6.0,
  "monte_carlo_repeats": 300,
  "species": [
    {
      "name": "CD9-IgG-AF647",
      "ligands_per_vesicle": 25,
      "probe_exclusion_diameter_nm": 12,
      "fluorophore_offset_nm": 8,
      "fluorophores_per_probe": 1,
      "ligand_accessible_fraction": 1.0
    }
  ]
}
```

## Output Meaning

Important fields in the report:

- `binding retention`: how much of the accessible ligand pool still gets occupied after steric competition
- `surface occupancy by exclusion caps`: approximate crowding pressure on the membrane
- `probes with a neighbor inside the proximity threshold`: how often fluorophores wind up very close
- `single-species capacity estimate`: best-case upper bound if that probe were alone on the vesicle

Heuristic risk labels:

- `low`: geometry/proximity effects are unlikely to dominate
- `moderate`: effects may start to bias intensity or multiplexing
- `high`: crowding is likely to matter experimentally
- `severe`: the design is strongly geometry-limited and/or fluorophore spacing is very small

## Important Limitations

This tool does **not** model:

- true antibody orientation physics
- membrane domain structure or non-random epitope clustering
- affinity / off-rates / avidity
- donor-acceptor spectral overlap explicitly
- intramolecular quenching inside one heavily labeled conjugate
- photobleaching, detector noise, or instrument thresholds
- mmCIF parsing in the browser app; the upload parser currently expects PDB-format coordinates
- detailed molecular orientation on the membrane, even in Monte Carlo mode

So the model should be used as a conservative design aid, not as a replacement for calibration experiments.

## Suggested Workflow

1. Start with your best guess for ligand copies per EV from single-EV data.
2. Run the model with a compact probe and then a bulky-probe version.
3. Reduce `surface_accessible_fraction` if you suspect corona / partial masking.
4. Compare single-marker versus multiplex configs.
5. Treat a shift from `low` to `moderate/high` as a cue to test smaller binders, lower panel size, or sequential designs.
