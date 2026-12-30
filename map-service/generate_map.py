# SPDX-License-Identifier: MPL-2.0
#!/usr/bin/env python3
"""Generate a text-free, full-width, email-ready DualRadar world map.

Input: a JSON list of story dictionaries. Each story needs:
    number, place, country, lat, lon

The script downloads and caches Natural Earth 1:110m country boundaries on
first run, highlights every country represented in the input, and exports a
1280x720 PNG (2x the intended 640px email display width).
"""

from __future__ import annotations

import argparse
import json
import math
import re
import sys
import tempfile
import zipfile
from pathlib import Path
from typing import Any

import geopandas as gpd
import matplotlib
matplotlib.use("Agg")  # Safe for scheduled/headless newsletter runs.
import matplotlib.pyplot as plt
import pandas as pd
import requests
from shapely.geometry import Point


# Natural Earth 1:110m Admin-0 country polygons (public-domain dataset).
NATURAL_EARTH_URL = (
    "https://naciscdn.org/naturalearth/110m/cultural/"
    "ne_110m_admin_0_countries.zip"
)
ROBINSON_CRS = "+proj=robin +lon_0=0 +datum=WGS84 +units=m +no_defs"

# Editorial palette. These can later be aligned with DualRadar's brand colours.
COLORS = {
    "page": "#F7F6F2",
    "ocean": "#EAF0F1",
    "land": "#DCE4E3",
    "highlight": "#C6A15B",
    "border": "#8C9A9C",
    "marker": "#3D2638",
    "marker_edge": "#FFFFFF",
    "number": "#FFFFFF",
    "title": "#183746",
    "muted": "#718087",
}

# Numbered location-pin styling. Offsets are measured in typographic points,
# so they remain visually consistent when the PNG is displayed at 640px.
# For dense areas, an individual story may override its position by adding
# "label_offset": [x, y] to that story in the JSON input.
PIN_STYLE = {
    "default_offsets": [
        (0, 31),
        (27, 23),
        (-27, 23),
        (0, -31),
        (31, -23),
        (-31, -23),
        (0, 40),
        (38, 0),
        (-38, 0),
    ],
    "font_size": 16,
    "font_weight": "bold",
    "badge_pad": 0.42,
    "badge_edge_width": 1.6,
    "line_width": 1.4,
    "line_color": "#173B50",
    "line_shrink_badge": 2,
    "line_shrink_target": 5,
    "target_size": 25,
    "target_edge_width": 1.8,
}

# Common names that may differ from Natural Earth's ADMIN field.
COUNTRY_ALIASES = {
    "usa": "United States of America",
    "us": "United States of America",
    "united states": "United States of America",
    "united states of america": "United States of America",
    "uk": "United Kingdom",
    "u.k.": "United Kingdom",
    "south korea": "South Korea",
    "north korea": "North Korea",
    "russia": "Russia",
    "ivory coast": "Côte d'Ivoire",
    "czech republic": "Czechia",
    "dr congo": "Democratic Republic of the Congo",
    "congo (kinshasa)": "Democratic Republic of the Congo",
}


def normalize_name(value: Any) -> str:
    """Normalize names for forgiving country-name matching."""
    text = str(value or "").strip().casefold()
    text = re.sub(r"[’']", "'", text)
    text = re.sub(r"\s+", " ", text)
    return text


def download_natural_earth(cache_dir: Path) -> Path:
    """Download and extract Natural Earth countries, retaining a local cache."""
    cache_dir.mkdir(parents=True, exist_ok=True)
    extracted_dir = cache_dir / "ne_110m_admin_0_countries"
    shapefile = extracted_dir / "ne_110m_admin_0_countries.shp"
    if shapefile.exists():
        return shapefile

    zip_path = cache_dir / "ne_110m_admin_0_countries.zip"
    print("Downloading Natural Earth country boundaries (first run only)...")
    try:
        with requests.get(NATURAL_EARTH_URL, stream=True, timeout=(15, 90)) as response:
            response.raise_for_status()
            with tempfile.NamedTemporaryFile(
                mode="wb", dir=cache_dir, suffix=".download", delete=False
            ) as temp_file:
                temp_path = Path(temp_file.name)
                for chunk in response.iter_content(chunk_size=1024 * 128):
                    if chunk:
                        temp_file.write(chunk)
        if not zipfile.is_zipfile(temp_path):
            temp_path.unlink(missing_ok=True)
            raise RuntimeError("The Natural Earth download was not a valid ZIP file.")
        temp_path.replace(zip_path)
    except Exception as exc:
        raise RuntimeError(
            "Could not download Natural Earth boundaries. Check your internet "
            "connection, or download the 1:110m Admin-0 Countries ZIP from "
            "https://www.naturalearthdata.com/downloads/110m-cultural-vectors/ "
            f"and place it at {zip_path}. Original error: {exc}"
        ) from exc

    extracted_dir.mkdir(parents=True, exist_ok=True)
    with zipfile.ZipFile(zip_path) as archive:
        archive.extractall(extracted_dir)

    if not shapefile.exists():
        raise RuntimeError(
            "The ZIP was extracted, but the expected Natural Earth shapefile "
            f"was not found in {extracted_dir}."
        )
    return shapefile


def load_world(cache_dir: Path) -> gpd.GeoDataFrame:
    shp_path = download_natural_earth(cache_dir)
    world = gpd.read_file(shp_path)
    if "ADMIN" not in world.columns:
        raise RuntimeError(
            "Unexpected Natural Earth file: the ADMIN country-name field is missing."
        )
    return world


def resolve_country_name(country: str) -> str:
    normalized = normalize_name(country)
    return COUNTRY_ALIASES.get(normalized, country.strip())


def validate_stories(stories: list[dict[str, Any]]) -> list[dict[str, Any]]:
    if not stories:
        raise ValueError("The input file contains no stories.")

    validated: list[dict[str, Any]] = []
    # A story may have more than one relevant location. Those locations share
    # the same visible number, but each geographic record must be unique.
    seen_locations: set[tuple[int, str, str, float, float]] = set()
    for index, story in enumerate(stories, start=1):
        required = ("number", "place", "country", "lat", "lon")
        missing = [field for field in required if field not in story]
        if missing:
            raise ValueError(f"Story {index} is missing fields: {', '.join(missing)}")

        try:
            number = int(story["number"])
            lat = float(story["lat"])
            lon = float(story["lon"])
        except (TypeError, ValueError) as exc:
            raise ValueError(f"Story {index} has an invalid number or coordinate.") from exc

        place = str(story["place"]).strip()
        country = str(story["country"]).strip()
        if number < 1:
            raise ValueError("Story numbers must be positive integers.")
        if not -90 <= lat <= 90 or not -180 <= lon <= 180:
            raise ValueError(f"Story {number} has coordinates outside valid ranges.")
        if not country or not place:
            raise ValueError(f"Story {number} must have a non-empty place and country.")

        location_key = (
            number,
            normalize_name(place),
            normalize_name(country),
            round(lat, 6),
            round(lon, 6),
        )
        if location_key in seen_locations:
            raise ValueError(
                f"Story {number} contains the same geographic location more than once."
            )
        seen_locations.add(location_key)
        validated.append({
            **story,
            "number": number,
            "lat": lat,
            "lon": lon,
            "country": resolve_country_name(str(story["country"])),
        })

    return sorted(validated, key=lambda item: item["number"])


def match_country(world: gpd.GeoDataFrame, country_name: str) -> gpd.GeoDataFrame:
    """Match a country against Natural Earth names, including common variants."""
    target = normalize_name(country_name)
    candidate_columns = [
        column for column in ("ADMIN", "NAME", "NAME_EN", "FORMAL_EN")
        if column in world.columns
    ]
    mask = False
    for column in candidate_columns:
        mask = mask | world[column].fillna("").map(normalize_name).eq(target)

    matches = world.loc[mask]
    if not matches.empty:
        return matches

    # A few extra practical matches for country names found in news copy.
    fallbacks = {
        "russia": "Russian Federation",
        "south korea": "Republic of Korea",
        "north korea": "Dem. Rep. Korea",
        "czechia": "Czech Republic",
        "the netherlands": "Netherlands",
    }
    alternative = fallbacks.get(target)
    if alternative:
        alt = normalize_name(alternative)
        for column in candidate_columns:
            matches = world.loc[world[column].fillna("").map(normalize_name).eq(alt)]
            if not matches.empty:
                return matches
    return matches


def choose_pin_offsets(
    coordinates: list[tuple[float, float]],
    custom_offsets: list[Any],
    ax: Any,
    min_label_distance_px: float = 40.0,
    min_target_distance_px: float = 13.0,
) -> list[tuple[float, float]]:
    """Choose callout offsets that keep numbered badges visually separated.

    Offsets remain in Matplotlib points, matching the existing pin design.
    The first choices are the original offsets; extra radial choices are only
    used when the default placement would overlap another badge or target.
    """
    ax.figure.canvas.draw()
    axes_box = ax.bbox
    points_px = [ax.transData.transform(xy) for xy in coordinates]
    scale = float(ax.figure.dpi) / 72.0
    occupied_labels: list[tuple[float, float]] = []
    chosen_offsets: list[tuple[float, float]] = []

    radial_offsets: list[tuple[float, float]] = []
    for radius in (36, 48, 60, 72, 84, 96, 108, 120):
        for angle in range(0, 360, 30):
            radians = math.radians(angle)
            radial_offsets.append((round(math.cos(radians) * radius), round(math.sin(radians) * radius)))

    for index, point_px in enumerate(points_px):
        candidates: list[tuple[float, float]] = []
        custom = custom_offsets[index] if index < len(custom_offsets) else None
        if isinstance(custom, (list, tuple)) and len(custom) == 2:
            try:
                candidates.append((float(custom[0]), float(custom[1])))
            except (TypeError, ValueError):
                pass
        candidates.extend(PIN_STYLE["default_offsets"][index % len(PIN_STYLE["default_offsets"]):])
        candidates.extend(PIN_STYLE["default_offsets"][:index % len(PIN_STYLE["default_offsets"])] )
        candidates.extend(radial_offsets)

        # De-duplicate offsets while preserving their priority order.
        unique_candidates: list[tuple[float, float]] = []
        seen: set[tuple[float, float]] = set()
        for candidate in candidates:
            key = (round(candidate[0], 2), round(candidate[1], 2))
            if key not in seen:
                seen.add(key)
                unique_candidates.append(candidate)

        chosen = None
        for offset in unique_candidates:
            center = (point_px[0] + offset[0] * scale, point_px[1] + offset[1] * scale)
            badge_radius = 18.0
            if (center[0] < axes_box.x0 + badge_radius or center[0] > axes_box.x1 - badge_radius or
                    center[1] < axes_box.y0 + badge_radius or center[1] > axes_box.y1 - badge_radius):
                continue
            label_collision = any(
                math.hypot(center[0] - other[0], center[1] - other[1]) < min_label_distance_px
                for other in occupied_labels
            )
            target_collision = any(
                math.hypot(center[0] - target[0], center[1] - target[1]) < min_target_distance_px
                for target in points_px
            )
            if not label_collision and not target_collision:
                chosen = offset
                occupied_labels.append(center)
                break

        if chosen is None:
            raise ValueError(
                "No s'ha trobat espai suficient per col·locar tots els marcadors sense solapaments."
            )
        chosen_offsets.append(chosen)

    return chosen_offsets


def make_map(
    stories: list[dict[str, Any]],
    output_path: Path,
    cache_dir: Path,
) -> Path:
    stories = validate_stories(stories)
    world = load_world(cache_dir)

    # Project polygons and point locations to Robinson, a balanced world-map projection.
    world_proj = world.to_crs(ROBINSON_CRS)
    points = gpd.GeoDataFrame(
        stories,
        geometry=[Point(item["lon"], item["lat"]) for item in stories],
        crs="EPSG:4326",
    ).to_crs(ROBINSON_CRS)

    # Identify country polygons to tint behind the numbered markers.
    highlight_parts = []
    unmatched_countries = []
    for country in sorted({item["country"] for item in stories}):
        matches = match_country(world, country)
        if matches.empty:
            unmatched_countries.append(country)
        else:
            highlight_parts.append(matches)

    highlighted = (
        gpd.GeoDataFrame(
            pd.concat(highlight_parts, ignore_index=True),
            geometry="geometry",
            crs=world.crs,
        ).to_crs(ROBINSON_CRS)
        if highlight_parts else None
    )

    # Full-bleed map canvas: no title, subtitle, footer, legend, or text.
    # The 1.2% outer margin keeps the map from touching the image edges.
    fig = plt.figure(figsize=(12.8, 7.2), dpi=100, facecolor=COLORS["page"])
    ax = fig.add_axes([0.012, 0.012, 0.976, 0.976])
    ax.set_facecolor(COLORS["ocean"])

    world_proj.plot(
        ax=ax,
        color=COLORS["land"],
        edgecolor=COLORS["border"],
        linewidth=0.42,
        zorder=1,
    )
    if highlighted is not None and not highlighted.empty:
        highlighted.plot(
            ax=ax,
            color=COLORS["highlight"],
            edgecolor=COLORS["border"],
            linewidth=0.52,
            zorder=2,
        )

    # Re-draw country borders over highlights so every international boundary remains clear.
    world_proj.boundary.plot(
        ax=ax, color=COLORS["border"], linewidth=0.42, zorder=3
    )

    # Establish the complete world extent before choosing pixel-aware label
    # offsets, so dense regions can be spread without overlapping badges.
    xmin, ymin, xmax, ymax = world_proj.total_bounds
    x_pad = (xmax - xmin) * 0.035
    y_pad = (ymax - ymin) * 0.065
    ax.set_xlim(xmin - x_pad, xmax + x_pad)
    ax.set_ylim(ymin - y_pad, ymax + y_pad)
    ax.set_aspect("equal", adjustable="datalim")
    ax.figure.canvas.draw()

    coordinates = [(geometry.x, geometry.y) for geometry in points.geometry]
    custom_offsets = [row.get("label_offset") for _, row in points.iterrows()]
    label_offsets = choose_pin_offsets(coordinates, custom_offsets, ax)

    # Numbered callout pins: each badge is offset from the actual location,
    # with a thin connector line pointing back to a small target ring.
    for index, (_, row) in enumerate(points.iterrows()):
        x = row.geometry.x
        y = row.geometry.y
        offset = label_offsets[index]

        ax.annotate(
            str(row["number"]),
            xy=(x, y),
            xytext=offset,
            textcoords="offset points",
            ha="center",
            va="center",
            fontsize=PIN_STYLE["font_size"],
            fontweight=PIN_STYLE["font_weight"],
            color=COLORS["marker"],
            family="DejaVu Sans",
            bbox={
                "boxstyle": f"circle,pad={PIN_STYLE['badge_pad']}",
                "facecolor": COLORS["marker"],
                "edgecolor": COLORS["marker_edge"],
                "linewidth": PIN_STYLE["badge_edge_width"],
            },
            arrowprops={
                # A plain line (no arrowhead) gives the clean editorial-pin look.
                "arrowstyle": "-",
                "color": PIN_STYLE["line_color"],
                "linewidth": PIN_STYLE["line_width"],
                "shrinkA": PIN_STYLE["line_shrink_badge"],
                "shrinkB": PIN_STYLE["line_shrink_target"],
                "connectionstyle": "arc3,rad=0.0",
            },
            annotation_clip=False,
            zorder=8,
        )

        # Number overlay, shifted slightly down inside the badge.
        ax.annotate(
            str(row["number"]),
            xy=(x, y),
            xytext=(offset[0], offset[1] - 1.5),
            textcoords="offset points",
            ha="center",
            va="center",
            fontsize=PIN_STYLE["font_size"],
            fontweight=PIN_STYLE["font_weight"],
            color=COLORS["number"],
            family="DejaVu Sans",
            annotation_clip=False,
            zorder=10,
        )

    # Draw all target rings last so they sit clearly above connector lines.
    ax.scatter(
        points.geometry.x,
        points.geometry.y,
        s=PIN_STYLE["target_size"],
        marker="D",
        facecolors=COLORS["page"],
        edgecolors=COLORS["marker"],
        linewidths=PIN_STYLE["target_edge_width"],
        zorder=9,
    )

    # Keep the map projection and full-bleed crop; all badges have already
    # been placed inside the axes with collision checks.
    ax.set_axis_off()

    output_path.parent.mkdir(parents=True, exist_ok=True)
    fig.savefig(
        output_path,
        dpi=100,
        facecolor=fig.get_facecolor(),
        format="png",
        metadata={"Software": "DualRadar map generator"},
    )
    plt.close(fig)

    if unmatched_countries:
        print(
            "Warning: these countries could not be matched for highlighting: "
            + ", ".join(unmatched_countries),
            file=sys.stderr,
        )
    print(f"Map saved to: {output_path}")
    print("PNG dimensions: 1280 x 720 px (designed for 640px email display).")
    return output_path


def main() -> None:
    parser = argparse.ArgumentParser(
        description="Generate an email-ready DualRadar world map from story locations."
    )
    parser.add_argument(
        "--input", type=Path,
        default=Path(__file__).with_name("sample_stories.json"),
        help="JSON file containing a list of stories (default: sample_stories.json).",
    )
    parser.add_argument(
        "--output", type=Path,
        default=Path(__file__).with_name("dualradar_world_map.png"),
        help="Output PNG path (default: dualradar_world_map.png).",
    )
    parser.add_argument(
        "--cache-dir", type=Path,
        default=Path(__file__).with_name("data"),
        help="Directory used to cache Natural Earth files.",
    )
    args = parser.parse_args()

    try:
        with args.input.open("r", encoding="utf-8") as file:
            stories = json.load(file)
        if not isinstance(stories, list):
            raise ValueError("The JSON root must be a list of story objects.")
        make_map(stories, args.output, args.cache_dir)
    except Exception as exc:
        parser.exit(1, f"Error: {exc}\n")


if __name__ == "__main__":
    main()
