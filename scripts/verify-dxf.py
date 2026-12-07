"""Optional independent DXF parser audit; install ezdxf separately to run it."""

import argparse
from collections import Counter
import json
import math
from pathlib import Path
import sys


def main():
    root = Path(__file__).resolve().parent.parent
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--dxf", type=Path, default=root / "examples/bolt-plate-160x100.dxf")
    parser.add_argument("--expected", type=Path, default=root / "examples/bolt-plate-160x100.json")
    parser.add_argument("--svg", type=Path, help="Optional independently rendered SVG output path")
    args = parser.parse_args()
    try:
        import ezdxf
    except ImportError:
        print("Optional dependency missing. Install it in your Python environment with: python -m pip install ezdxf", file=sys.stderr)
        return 2

    parameters = json.loads(args.expected.read_text(encoding="utf-8-sig"))
    names = ("width", "height", "holeDiameter", "pitchX", "pitchY")
    if not all(type(parameters.get(name)) in (int, float) and
               math.isfinite(parameters[name]) and parameters[name] > 0 for name in names):
        raise ValueError("Expected JSON must contain five positive finite numeric parameters.")
    w, h, diameter, px, py = (parameters[name] for name in names)

    # Deliberately use normal readfile, never recovery or auto-repair imports.
    doc = ezdxf.readfile(args.dxf)
    modelspace = doc.modelspace()
    audit = doc.audit()
    checks = {}

    def require(name, condition, message):
        checks[name] = bool(condition)
        if not condition:
            raise ValueError(message)

    require("r2000_or_later", doc.dxfversion.startswith("AC") and
            int(doc.dxfversion[2:]) >= 1015, "DXF must be R2000/AC1015 or later.")
    require("millimetres", doc.units == 4, "DXF INSUNITS must declare millimetres (4).")
    require("clean_audit", not audit.errors and not audit.fixes,
            f"DXF audit returned {len(audit.errors)} errors and {len(audit.fixes)} fixes.")

    outline = list(modelspace.query('LINE[layer=="OUTLINE"]'))
    points = [p for line in outline for p in (line.dxf.start, line.dxf.end)]
    if not points:
        raise ValueError("No OUTLINE lines found.")
    bounds = [min(p.x for p in points), min(p.y for p in points),
              max(p.x for p in points), max(p.y for p in points)]
    expected_bounds = [-w / 2, -h / 2, w / 2, h / 2]
    corners = [(-w / 2, -h / 2), (w / 2, -h / 2), (w / 2, h / 2), (-w / 2, h / 2)]
    expected_edges = sorted(tuple(sorted((corners[i], corners[(i + 1) % 4]))) for i in range(4))
    actual_edges = sorted(tuple(sorted(((line.dxf.start.x, line.dxf.start.y),
                                        (line.dxf.end.x, line.dxf.end.y)))) for line in outline)
    require("outline", bounds == expected_bounds and actual_edges == expected_edges,
            "OUTLINE is not the expected centered rectangular plate.")

    holes = sorted((circle.dxf.center.x, circle.dxf.center.y, circle.dxf.radius)
                   for circle in modelspace.query('CIRCLE[layer=="HOLES"]'))
    expected_holes = sorted((x, y, diameter / 2) for x in (-px / 2, px / 2) for y in (-py / 2, py / 2))
    require("holes", holes == expected_holes, "HOLES must contain the four expected centers and radii.")
    pitches = [max(x for x, _, _ in holes) - min(x for x, _, _ in holes),
               max(y for _, y, _ in holes) - min(y for _, y, _ in holes)]
    require("hole_pitches", pitches == [px, py], "Measured hole pitches differ from the expected parameters.")

    texts = [text.dxf.text for text in modelspace.query('TEXT[layer=="DIM_TEXT"]')]

    def numeric_label(text, expected):
        try:
            return float(text) == expected
        except ValueError:
            return False

    labels_ok = all(any(numeric_label(text, value) for text in texts) for value in (w, h, px, py))
    callout_ok = any(text.lower().startswith("4-%%c") and numeric_label(text[5:], diameter) for text in texts)
    require("dimension_texts", labels_ok and callout_ok,
            "Required overall dimensions, pitches, or four-hole diameter callout are missing.")
    require("dimension_linework", bool(modelspace.query('LINE[layer=="DIMENSION"]')) and
            bool(modelspace.query('SOLID[layer=="DIMENSION"]')),
            "Dimension linework or filled arrowheads are missing.")

    report = {
        "parser": {"name": "ezdxf", "version": ezdxf.__version__, "read_mode": "readfile (no recovery)"},
        "dxf_file": args.dxf.name,
        "dxf_version": doc.dxfversion,
        "units": doc.units,
        "audit": {"errors": len(audit.errors), "fixes": len(audit.fixes)},
        "entity_counts": dict(Counter(entity.dxftype() for entity in modelspace)),
        "outline": {"bounds": bounds, "width": bounds[2] - bounds[0], "height": bounds[3] - bounds[1]},
        "holes": [{"center": [x, y], "radius": radius} for x, y, radius in holes],
        "pitches": pitches,
        "dimension_texts": texts,
        "checks": checks,
        "checks_passed": sum(checks.values()),
        "checks_total": len(checks),
        "scope": "Independent DXF parser audit; not verification in a CAD viewer."
    }
    if args.svg:
        from ezdxf.addons.drawing import Frontend, RenderContext, config, layout, svg
        backend = svg.SVGBackend()
        configuration = config.Configuration(background_policy=config.BackgroundPolicy.WHITE,
                                             color_policy=config.ColorPolicy.BLACK)
        Frontend(RenderContext(doc), backend, config=configuration).draw_layout(modelspace, finalize=True)
        page = layout.Page(0, 0, layout.Units.mm, margins=layout.Margins.all(5))
        args.svg.parent.mkdir(parents=True, exist_ok=True)
        args.svg.write_text(backend.get_string(page), encoding="utf-8")
        report["independent_render"] = {"backend": "ezdxf SVGBackend", "file": args.svg.name}
    print(json.dumps(report, indent=2))
    return 0


if __name__ == "__main__":
    try:
        sys.exit(main())
    except (ValueError, OSError, KeyError, RuntimeError) as error:
        print(f"DXF verification failed: {error}", file=sys.stderr)
        sys.exit(1)
