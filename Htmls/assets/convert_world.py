import argparse
import json
import math
import re
import sys
from pathlib import Path


IDENTITY_MATRIX = [
    1, 0, 0, 0,
    0, 1, 0, 0,
    0, 0, 1, 0,
    0, 0, 0, 1,
]


def multiply_matrices(left, right):
    return [
        sum(left[k * 4 + row] * right[column * 4 + k] for k in range(4))
        for column in range(4)
        for row in range(4)
    ]


def parse_world_javascript(contents):
    match = re.search(r"\b(?:const|let|var)\s+worldData\s*=\s*", contents)
    if not match:
        raise ValueError("The JavaScript file does not declare `worldData`.")

    start = contents.find("{", match.end())
    if start < 0:
        raise ValueError("The `worldData` declaration has no object value.")

    depth = 0
    in_string = False
    escaped = False
    for index in range(start, len(contents)):
        char = contents[index]
        if in_string:
            if escaped:
                escaped = False
            elif char == "\\":
                escaped = True
            elif char == '"':
                in_string = False
            continue

        if char == '"':
            in_string = True
        elif char == "{":
            depth += 1
        elif char == "}":
            depth -= 1
            if depth == 0:
                return json.loads(contents[start:index + 1])

    raise ValueError("The `worldData` object is not properly closed.")


def load_source(path):
    contents = path.read_text(encoding="utf-8-sig")
    try:
        data = json.loads(contents)
    except json.JSONDecodeError:
        data = parse_world_javascript(contents)

    if "staticBoxes" in data:
        return normalize_existing_world(data)
    if "scene" in data:
        return convert_three_export(data)
    raise ValueError(
        "Unrecognized input. Expected a Three.js Object3D.toJSON export "
        "or a JavaScript file declaring `const worldData`."
    )


def normalize_existing_world(data):
    if not isinstance(data.get("staticBoxes"), list):
        raise ValueError("The world data must contain a `staticBoxes` array.")

    boxes = []
    for index, box in enumerate(data["staticBoxes"]):
        matrix = box.get("matrix")
        if not isinstance(matrix, list) or len(matrix) != 16:
            raise ValueError(f"staticBoxes[{index}] must have a 16-number matrix.")
        if not all(isinstance(value, (int, float)) and math.isfinite(value) for value in matrix):
            raise ValueError(f"staticBoxes[{index}] has a non-finite matrix value.")
        if not isinstance(box.get("geom"), dict):
            raise ValueError(f"staticBoxes[{index}] is missing its geometry descriptor.")
        boxes.append(box)

    return {
        "levelName": data.get("levelName", "Converted World"),
        "fog": data.get("fog"),
        "staticBoxes": boxes,
        "groups": data.get("groups", []),
    }


def map_geometry(geometry):
    geometry_type = geometry["type"]
    if geometry_type == "BoxGeometry":
        return {
            "type": "Box",
            "width": geometry["width"],
            "height": geometry["height"],
            "depth": geometry["depth"],
        }
    if geometry_type in ("DodecahedronGeometry", "CylinderGeometry", "TorusGeometry", "LatheGeometry"):
        fields = {
            "DodecahedronGeometry": ("radius", "detail"),
            "CylinderGeometry": (
                "radiusTop", "radiusBottom", "height", "radialSegments",
                "heightSegments", "openEnded", "thetaStart", "thetaLength",
            ),
            "TorusGeometry": ("radius", "tube", "radialSegments", "tubularSegments", "arc"),
            "LatheGeometry": ("points", "segments", "phiStart", "phiLength"),
        }[geometry_type]
        return {
            "type": "Lathe" if geometry_type == "LatheGeometry" else (
                "Cylinder" if geometry_type == "CylinderGeometry" else (
                    "Torus" if geometry_type == "TorusGeometry" else geometry_type
                )
            ),
            **{key: geometry[key] for key in fields if key in geometry},
        }
    if geometry_type == "TextGeometry":
        options = dict(geometry.get("options", {}))
        options["height"] = options.pop("depth", 0.2)
        return {"type": "Text", "params": options}
    raise ValueError(f"Unsupported Three.js geometry type: {geometry_type}")


def convert_three_export(data):
    scene = data["scene"]
    if not isinstance(scene, dict) or not isinstance(scene.get("object"), dict):
        raise ValueError("The Three.js export is missing scene.object.")

    geometries = {item["uuid"]: item for item in scene.get("geometries", [])}
    materials = {item["uuid"]: item for item in scene.get("materials", [])}
    meshes = []

    def visit(obj, parent_matrix, inherited_visible=True):
        local_matrix = obj.get("matrix", IDENTITY_MATRIX)
        if len(local_matrix) != 16 or not all(
            isinstance(value, (int, float)) and math.isfinite(value)
            for value in local_matrix
        ):
            raise ValueError(f"Object {obj.get('name')!r} has an invalid matrix.")
        world_matrix = multiply_matrices(parent_matrix, local_matrix)
        visible = inherited_visible and obj.get("visible", True)

        if obj.get("type") == "Mesh":
            geometry_id = obj.get("geometry")
            if geometry_id not in geometries:
                raise ValueError(f"Mesh {obj.get('name')!r} references a missing geometry.")
            material_id = obj.get("material")
            if isinstance(material_id, list):
                if len(material_id) != 1:
                    raise ValueError(
                        f"Mesh {obj.get('name')!r} uses multiple materials, "
                        "which this game's world loader does not support."
                    )
                material_id = material_id[0]
            if material_id not in materials:
                raise ValueError(f"Mesh {obj.get('name')!r} references a missing material.")

            material = materials[material_id]
            geometry = geometries[geometry_id]
            meshes.append({
                "name": obj.get("name", ""),
                "matrix": world_matrix,
                "color": material.get("color", 0xFFFFFF),
                "opacity": material.get("opacity", 1),
                "transparent": material.get("transparent", False),
                "materialType": material.get("type", "MeshStandardMaterial"),
                "visible": visible,
                "geom": map_geometry(geometry),
                "geometry_ref": geometry_id,
            })

        for child in obj.get("children", []):
            visit(child, world_matrix, visible)

    visit(scene["object"], IDENTITY_MATRIX)
    return {
        "levelName": Path(data.get("metadata", {}).get("generator", "Three.js world")).stem
        if data.get("metadata", {}).get("generator")
        else "Converted Three.js world",
        "fog": None,
        "staticBoxes": meshes,
        "groups": [],
    }


def main():
    assets_dir = Path(__file__).resolve().parent
    parser = argparse.ArgumentParser(
        description="Convert a Three.js JSON export or worldData JavaScript file "
                    "into the game's Three.js world format."
    )
    parser.add_argument(
        "input",
        nargs="?",
        type=Path,
        default=assets_dir / "project.json",
        help="Input project.json or Three.js file (default: project.json beside this script).",
    )
    parser.add_argument(
        "output",
        nargs="?",
        type=Path,
        default=assets_dir / "Three.js",
        help="Output file (default: Three.js beside this script).",
    )
    args = parser.parse_args()

    try:
        world = load_source(args.input)
        output = (
            "// Generated by convert_world.py\n"
            "const worldData = "
            + json.dumps(world, ensure_ascii=True, indent=2, allow_nan=False)
            + ";\n"
        )
        args.output.parent.mkdir(parents=True, exist_ok=True)
        args.output.write_text(output, encoding="utf-8")
    except (OSError, ValueError, KeyError, TypeError, json.JSONDecodeError) as error:
        print(f"Conversion failed: {error}", file=sys.stderr)
        return 1

    print(f"Converted {args.input} -> {args.output} ({len(world['staticBoxes'])} meshes)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
