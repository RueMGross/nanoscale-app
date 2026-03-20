#!/usr/bin/env python3
from __future__ import annotations

import argparse
import json
import math
import random
import statistics
import sys
from dataclasses import dataclass
from pathlib import Path
from typing import Any


HEX_PACKING_EFFICIENCY = math.pi / (2.0 * math.sqrt(3.0))


@dataclass(frozen=True)
class ProbeSpecies:
    name: str
    ligands_per_vesicle: int
    probe_exclusion_diameter_nm: float
    fluorophore_offset_nm: float = 8.0
    fluorophores_per_probe: int = 1
    ligand_accessible_fraction: float = 1.0

    @property
    def exclusion_radius_nm(self) -> float:
        return self.probe_exclusion_diameter_nm / 2.0


@dataclass(frozen=True)
class ModelConfig:
    vesicle_diameter_nm: float
    surface_accessible_fraction: float = 1.0
    proximity_threshold_nm: float = 6.0
    monte_carlo_repeats: int = 200
    seed: int | None = None
    species: tuple[ProbeSpecies, ...] = ()

    @property
    def vesicle_radius_nm(self) -> float:
        return self.vesicle_diameter_nm / 2.0

    @property
    def accessible_surface_area_nm2(self) -> float:
        return sphere_area_nm2(self.vesicle_radius_nm) * self.surface_accessible_fraction


def sphere_area_nm2(radius_nm: float) -> float:
    return 4.0 * math.pi * radius_nm * radius_nm


def clamp(value: float, low: float, high: float) -> float:
    return max(low, min(high, value))


def spherical_cap_area_nm2(radius_nm: float, geodesic_radius_nm: float) -> float:
    geodesic_radius_nm = clamp(geodesic_radius_nm, 0.0, math.pi * radius_nm)
    if radius_nm == 0:
        return 0.0
    return 2.0 * math.pi * radius_nm * radius_nm * (
        1.0 - math.cos(geodesic_radius_nm / radius_nm)
    )


def dot(a: tuple[float, float, float], b: tuple[float, float, float]) -> float:
    return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]


def scale(vector: tuple[float, float, float], factor: float) -> tuple[float, float, float]:
    return (vector[0] * factor, vector[1] * factor, vector[2] * factor)


def random_point_on_accessible_surface(
    rng: random.Random,
    surface_accessible_fraction: float,
) -> tuple[float, float, float]:
    if not 0.0 < surface_accessible_fraction <= 1.0:
        raise ValueError("surface_accessible_fraction must be in the interval (0, 1].")

    z_min = 1.0 - 2.0 * surface_accessible_fraction
    z = rng.uniform(z_min, 1.0)
    phi = rng.uniform(0.0, 2.0 * math.pi)
    radial = math.sqrt(max(0.0, 1.0 - z * z))
    return (radial * math.cos(phi), radial * math.sin(phi), z)


def build_config_from_dict(data: dict[str, Any]) -> ModelConfig:
    species_raw = data.get("species", [])
    if not species_raw:
        raise ValueError("Config must contain a non-empty 'species' list.")

    species = []
    for index, raw_species in enumerate(species_raw, start=1):
        try:
            species.append(
                ProbeSpecies(
                    name=str(raw_species["name"]),
                    ligands_per_vesicle=int(raw_species["ligands_per_vesicle"]),
                    probe_exclusion_diameter_nm=float(raw_species["probe_exclusion_diameter_nm"]),
                    fluorophore_offset_nm=float(raw_species.get("fluorophore_offset_nm", 8.0)),
                    fluorophores_per_probe=int(raw_species.get("fluorophores_per_probe", 1)),
                    ligand_accessible_fraction=float(
                        raw_species.get("ligand_accessible_fraction", 1.0)
                    ),
                )
            )
        except KeyError as exc:
            raise ValueError(
                f"Species entry #{index} is missing required key: {exc.args[0]}"
            ) from exc

    return ModelConfig(
        vesicle_diameter_nm=float(data["vesicle_diameter_nm"]),
        surface_accessible_fraction=float(data.get("surface_accessible_fraction", 1.0)),
        proximity_threshold_nm=float(data.get("proximity_threshold_nm", 6.0)),
        monte_carlo_repeats=int(data.get("monte_carlo_repeats", 200)),
        seed=None if data.get("seed") is None else int(data["seed"]),
        species=tuple(species),
    )


def load_config(path: Path) -> ModelConfig:
    with path.open("r", encoding="utf-8") as handle:
        raw = json.load(handle)
    if not isinstance(raw, dict):
        raise ValueError("The config file must contain a JSON object.")
    return build_config_from_dict(raw)


def analytical_single_species_capacity(config: ModelConfig, species: ProbeSpecies) -> int:
    planar_probe_area = math.pi * species.exclusion_radius_nm ** 2
    if planar_probe_area <= 0:
        return 0
    estimate = config.accessible_surface_area_nm2 * HEX_PACKING_EFFICIENCY / planar_probe_area
    return max(0, int(math.floor(estimate)))


def validate_config(config: ModelConfig) -> None:
    if config.vesicle_diameter_nm <= 0:
        raise ValueError("vesicle_diameter_nm must be > 0.")
    if not 0.0 < config.surface_accessible_fraction <= 1.0:
        raise ValueError("surface_accessible_fraction must be in the interval (0, 1].")
    if config.proximity_threshold_nm <= 0:
        raise ValueError("proximity_threshold_nm must be > 0.")
    if config.monte_carlo_repeats <= 0:
        raise ValueError("monte_carlo_repeats must be > 0.")

    for species in config.species:
        if species.ligands_per_vesicle < 0:
            raise ValueError(f"{species.name}: ligands_per_vesicle must be >= 0.")
        if species.probe_exclusion_diameter_nm <= 0:
            raise ValueError(f"{species.name}: probe_exclusion_diameter_nm must be > 0.")
        if species.fluorophore_offset_nm < 0:
            raise ValueError(f"{species.name}: fluorophore_offset_nm must be >= 0.")
        if species.fluorophores_per_probe <= 0:
            raise ValueError(f"{species.name}: fluorophores_per_probe must be >= 1.")
        if not 0.0 <= species.ligand_accessible_fraction <= 1.0:
            raise ValueError(
                f"{species.name}: ligand_accessible_fraction must be in the interval [0, 1]."
            )


def accessible_ligand_count(species: ProbeSpecies) -> int:
    return max(0, int(round(species.ligands_per_vesicle * species.ligand_accessible_fraction)))


def run_single_simulation(config: ModelConfig, rng: random.Random) -> dict[str, Any]:
    candidates: list[tuple[int, tuple[float, float, float]]] = []
    accessible_ligands: list[int] = []
    for species_index, species in enumerate(config.species):
        count = accessible_ligand_count(species)
        accessible_ligands.append(count)
        for _ in range(count):
            candidates.append(
                (
                    species_index,
                    random_point_on_accessible_surface(rng, config.surface_accessible_fraction),
                )
            )

    rng.shuffle(candidates)

    accepted: list[tuple[int, tuple[float, float, float]]] = []
    bound_counts = [0 for _ in config.species]
    vesicle_radius_nm = config.vesicle_radius_nm

    for species_index, candidate_point in candidates:
        candidate_species = config.species[species_index]
        blocked = False
        for bound_species_index, bound_point in accepted:
            bound_species = config.species[bound_species_index]
            min_distance_nm = (
                candidate_species.exclusion_radius_nm + bound_species.exclusion_radius_nm
            )
            cosine_threshold = math.cos(min_distance_nm / vesicle_radius_nm)
            if dot(candidate_point, bound_point) > cosine_threshold:
                blocked = True
                break
        if not blocked:
            accepted.append((species_index, candidate_point))
            bound_counts[species_index] += 1

    cap_areas = [
        spherical_cap_area_nm2(
            config.vesicle_radius_nm,
            config.species[species_index].exclusion_radius_nm,
        )
        for species_index, _ in accepted
    ]
    occupancy_fraction = (
        sum(cap_areas) / config.accessible_surface_area_nm2
        if config.accessible_surface_area_nm2 > 0
        else 0.0
    )

    fluorophore_positions = [
        (
            species_index,
            scale(
                unit_point,
                config.vesicle_radius_nm + config.species[species_index].fluorophore_offset_nm,
            ),
        )
        for species_index, unit_point in accepted
    ]

    nearest_neighbor_distances: list[float] = []
    close_neighbor_flags: list[bool] = []
    close_pair_count = 0
    proximity_threshold_sq = config.proximity_threshold_nm ** 2
    species_close_neighbors = [0 for _ in config.species]
    species_probe_totals = [0 for _ in config.species]

    for probe_index, (species_index, fluorophore_point) in enumerate(fluorophore_positions):
        species_probe_totals[species_index] += 1
        distances_sq = []
        for other_index, (_, other_point) in enumerate(fluorophore_positions):
            if probe_index == other_index:
                continue
            distance_sq = (
                (fluorophore_point[0] - other_point[0]) ** 2 +
                (fluorophore_point[1] - other_point[1]) ** 2 +
                (fluorophore_point[2] - other_point[2]) ** 2
            )
            distances_sq.append(distance_sq)
            if probe_index < other_index and distance_sq < proximity_threshold_sq:
                close_pair_count += 1

        if distances_sq:
            nearest = math.sqrt(min(distances_sq))
            nearest_neighbor_distances.append(nearest)
            is_close = nearest < config.proximity_threshold_nm
            close_neighbor_flags.append(is_close)
            if is_close:
                species_close_neighbors[species_index] += 1

    return {
        "accessible_ligands": accessible_ligands,
        "bound_counts": bound_counts,
        "occupancy_fraction": occupancy_fraction,
        "nearest_neighbor_distances": nearest_neighbor_distances,
        "close_neighbor_flags": close_neighbor_flags,
        "close_pair_count": close_pair_count,
        "species_close_neighbors": species_close_neighbors,
        "species_probe_totals": species_probe_totals,
    }


def summarize_simulations(config: ModelConfig) -> dict[str, Any]:
    rng = random.Random(config.seed)

    bound_count_samples = [[] for _ in config.species]
    occupancy_samples: list[float] = []
    close_pair_samples: list[int] = []
    nearest_neighbor_distances: list[float] = []
    close_neighbor_flags: list[bool] = []
    species_close_neighbors_totals = [0 for _ in config.species]
    species_probe_totals = [0 for _ in config.species]
    accessible_ligand_samples = [[] for _ in config.species]

    for _ in range(config.monte_carlo_repeats):
        result = run_single_simulation(config, rng)
        occupancy_samples.append(result["occupancy_fraction"])
        close_pair_samples.append(result["close_pair_count"])
        nearest_neighbor_distances.extend(result["nearest_neighbor_distances"])
        close_neighbor_flags.extend(result["close_neighbor_flags"])
        for index, count in enumerate(result["bound_counts"]):
            bound_count_samples[index].append(count)
        for index, count in enumerate(result["accessible_ligands"]):
            accessible_ligand_samples[index].append(count)
        for index, count in enumerate(result["species_close_neighbors"]):
            species_close_neighbors_totals[index] += count
        for index, count in enumerate(result["species_probe_totals"]):
            species_probe_totals[index] += count

    species_summary = []
    for species, bound_samples, accessible_samples, close_neighbors, probe_total in zip(
        config.species,
        bound_count_samples,
        accessible_ligand_samples,
        species_close_neighbors_totals,
        species_probe_totals,
    ):
        accessible_mean = statistics.mean(accessible_samples)
        bound_mean = statistics.mean(bound_samples)
        bound_fraction = bound_mean / accessible_mean if accessible_mean else 0.0
        close_neighbor_fraction = close_neighbors / probe_total if probe_total else 0.0
        species_summary.append(
            {
                "name": species.name,
                "analytical_single_species_capacity": analytical_single_species_capacity(
                    config, species
                ),
                "accessible_ligands_mean": accessible_mean,
                "bound_mean": bound_mean,
                "bound_stdev": statistics.pstdev(bound_samples),
                "bound_fraction": bound_fraction,
                "close_neighbor_fraction": close_neighbor_fraction,
                "fluorophores_per_probe": species.fluorophores_per_probe,
                "probe_exclusion_diameter_nm": species.probe_exclusion_diameter_nm,
            }
        )

    total_accessible_ligands = sum(item["accessible_ligands_mean"] for item in species_summary)
    total_bound = sum(item["bound_mean"] for item in species_summary)
    overall_bound_fraction = (
        total_bound / total_accessible_ligands if total_accessible_ligands else 0.0
    )
    close_neighbor_fraction = (
        sum(1 for flag in close_neighbor_flags if flag) / len(close_neighbor_flags)
        if close_neighbor_flags
        else 0.0
    )
    median_nearest_neighbor = (
        statistics.median(nearest_neighbor_distances)
        if nearest_neighbor_distances
        else None
    )

    return {
        "vesicle_diameter_nm": config.vesicle_diameter_nm,
        "surface_area_nm2": sphere_area_nm2(config.vesicle_radius_nm),
        "accessible_surface_area_nm2": config.accessible_surface_area_nm2,
        "proximity_threshold_nm": config.proximity_threshold_nm,
        "monte_carlo_repeats": config.monte_carlo_repeats,
        "species": species_summary,
        "total_accessible_ligands_mean": total_accessible_ligands,
        "total_bound_mean": total_bound,
        "overall_bound_fraction": overall_bound_fraction,
        "occupancy_fraction_mean": statistics.mean(occupancy_samples),
        "occupancy_fraction_stdev": statistics.pstdev(occupancy_samples),
        "close_pair_count_mean": statistics.mean(close_pair_samples),
        "close_neighbor_fraction": close_neighbor_fraction,
        "median_nearest_neighbor_nm": median_nearest_neighbor,
    }


def classify_crowding_risk(overall_bound_fraction: float, occupancy_fraction: float) -> str:
    if overall_bound_fraction < 0.60 or occupancy_fraction > 0.35:
        return "severe"
    if overall_bound_fraction < 0.80 or occupancy_fraction > 0.20:
        return "high"
    if overall_bound_fraction < 0.95 or occupancy_fraction > 0.10:
        return "moderate"
    return "low"


def classify_proximity_risk(
    close_neighbor_fraction: float,
    median_nearest_neighbor_nm: float | None,
    proximity_threshold_nm: float,
) -> str:
    if median_nearest_neighbor_nm is None:
        return "none"
    if (
        close_neighbor_fraction > 0.25
        or median_nearest_neighbor_nm < proximity_threshold_nm
    ):
        return "severe"
    if (
        close_neighbor_fraction > 0.10
        or median_nearest_neighbor_nm < 1.5 * proximity_threshold_nm
    ):
        return "high"
    if (
        close_neighbor_fraction > 0.02
        or median_nearest_neighbor_nm < 2.5 * proximity_threshold_nm
    ):
        return "moderate"
    return "low"


def build_single_species_config(args: argparse.Namespace) -> ModelConfig:
    return ModelConfig(
        vesicle_diameter_nm=args.vesicle_diameter_nm,
        surface_accessible_fraction=args.surface_accessible_fraction,
        proximity_threshold_nm=args.proximity_threshold_nm,
        monte_carlo_repeats=args.monte_carlo_repeats,
        seed=args.seed,
        species=(
            ProbeSpecies(
                name=args.name,
                ligands_per_vesicle=args.ligands_per_vesicle,
                probe_exclusion_diameter_nm=args.probe_exclusion_diameter_nm,
                fluorophore_offset_nm=args.fluorophore_offset_nm,
                fluorophores_per_probe=args.fluorophores_per_probe,
                ligand_accessible_fraction=args.ligand_accessible_fraction,
            ),
        ),
    )


def render_text_report(summary: dict[str, Any]) -> str:
    crowding_risk = classify_crowding_risk(
        summary["overall_bound_fraction"],
        summary["occupancy_fraction_mean"],
    )
    proximity_risk = classify_proximity_risk(
        summary["close_neighbor_fraction"],
        summary["median_nearest_neighbor_nm"],
        summary["proximity_threshold_nm"],
    )

    lines = [
        "EV Surface Crowding Report",
        "",
        f"Vesicle diameter: {summary['vesicle_diameter_nm']:.1f} nm",
        f"Total surface area: {summary['surface_area_nm2']:.1f} nm^2",
        f"Accessible surface area: {summary['accessible_surface_area_nm2']:.1f} nm^2",
        f"Monte Carlo repeats: {summary['monte_carlo_repeats']}",
        f"Proximity threshold: {summary['proximity_threshold_nm']:.1f} nm",
        "",
        "Overall",
        f"  Mean accessible ligands: {summary['total_accessible_ligands_mean']:.2f}",
        f"  Mean bound probes: {summary['total_bound_mean']:.2f}",
        f"  Binding retention: {100.0 * summary['overall_bound_fraction']:.1f}%",
        (
            "  Surface occupancy by exclusion caps: "
            f"{100.0 * summary['occupancy_fraction_mean']:.1f}% "
            f"(sd {100.0 * summary['occupancy_fraction_stdev']:.1f}%)"
        ),
        (
            "  Probes with a neighbor inside the proximity threshold: "
            f"{100.0 * summary['close_neighbor_fraction']:.1f}%"
        ),
        (
            "  Median nearest fluorophore distance: "
            f"{summary['median_nearest_neighbor_nm']:.2f} nm"
            if summary["median_nearest_neighbor_nm"] is not None
            else "  Median nearest fluorophore distance: not applicable"
        ),
        f"  Mean close fluorophore pairs per vesicle: {summary['close_pair_count_mean']:.2f}",
        f"  Crowding risk: {crowding_risk}",
        f"  Proximity/FRET risk: {proximity_risk}",
        "",
        "By species",
    ]

    for species in summary["species"]:
        lines.extend(
            [
                f"  {species['name']}",
                (
                    "    Bound probes: "
                    f"{species['bound_mean']:.2f} +/- {species['bound_stdev']:.2f} "
                    f"of {species['accessible_ligands_mean']:.2f} accessible ligands "
                    f"({100.0 * species['bound_fraction']:.1f}%)"
                ),
                (
                    "    Analytical single-species capacity if alone on the vesicle: "
                    f"{species['analytical_single_species_capacity']}"
                ),
                (
                    "    Probe exclusion diameter: "
                    f"{species['probe_exclusion_diameter_nm']:.1f} nm"
                ),
                (
                    "    Fraction with a close fluorophore neighbor: "
                    f"{100.0 * species['close_neighbor_fraction']:.1f}%"
                ),
            ]
        )
        if species["fluorophores_per_probe"] > 4:
            lines.append(
                "    Warning: fluorophores_per_probe > 4 raises a separate intra-probe "
                "self-quenching risk not explicitly simulated here."
            )

    lines.extend(
        [
            "",
            "Interpretation",
            "  low: geometry/proximity effects are unlikely to dominate the assay.",
            "  moderate: crowding or quenching can start to bias the apparent signal.",
            "  high: binding competition or signal suppression is likely to matter.",
            "  severe: the assay is strongly geometry-limited and/or fluorophores are very close.",
        ]
    )

    return "\n".join(lines)


def create_argument_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        description=(
            "Simplified EV surface crowding model for estimating steric occupancy "
            "and fluorophore proximity on nanoscale vesicles."
        )
    )
    subparsers = parser.add_subparsers(dest="command", required=True)

    single = subparsers.add_parser(
        "single",
        help="Run a single-species model directly from command line arguments.",
    )
    single.add_argument("--name", default="probe")
    single.add_argument("--vesicle-diameter-nm", type=float, required=True)
    single.add_argument("--ligands-per-vesicle", type=int, required=True)
    single.add_argument("--probe-exclusion-diameter-nm", type=float, required=True)
    single.add_argument("--fluorophore-offset-nm", type=float, default=8.0)
    single.add_argument("--fluorophores-per-probe", type=int, default=1)
    single.add_argument("--ligand-accessible-fraction", type=float, default=1.0)
    single.add_argument("--surface-accessible-fraction", type=float, default=1.0)
    single.add_argument("--proximity-threshold-nm", type=float, default=6.0)
    single.add_argument("--monte-carlo-repeats", type=int, default=200)
    single.add_argument("--seed", type=int)
    single.add_argument("--json-output", action="store_true")

    config = subparsers.add_parser(
        "config",
        help="Run a multi-species model from a JSON config file.",
    )
    config.add_argument("config_path", type=Path)
    config.add_argument("--json-output", action="store_true")

    return parser


def main() -> int:
    parser = create_argument_parser()
    args = parser.parse_args()

    try:
        if args.command == "single":
            config = build_single_species_config(args)
            json_output = args.json_output
        else:
            config = load_config(args.config_path)
            json_output = args.json_output

        validate_config(config)
        summary = summarize_simulations(config)

        if json_output:
            print(json.dumps(summary, indent=2))
        else:
            print(render_text_report(summary))
        return 0
    except Exception as exc:
        print(f"Error: {exc}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
