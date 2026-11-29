"""
build_avatar_3d.py — Build a sculpted 2.5D multi-layer relief puppet (hero_avatar.glb)
that preserves 100% of the original illustrated character art with real 3D curvature and parallax.

Run headless with Blender:
  /Applications/Blender.app/Contents/MacOS/blender --background --python tools/build_avatar_3d.py
"""

import math
import os
import bpy
import bmesh
from mathutils import Vector

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
PROJECT_ROOT = os.path.dirname(SCRIPT_DIR)
OUT_PATH = os.path.join(PROJECT_ROOT, "assets", "models", "hero_avatar.glb")


def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def make_empty(name, location=(0, 0, 0), parent=None):
    empty = bpy.data.objects.new(name, None)
    empty.empty_display_type = 'PLAIN_AXES'
    empty.empty_display_size = 0.05
    empty.location = Vector(location)
    bpy.context.collection.objects.link(empty)
    if parent:
        empty.parent = parent
    return empty


def make_material(name):
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    if bsdf:
        bsdf.inputs["Base Color"].default_value = (1.0, 1.0, 1.0, 1.0)
        bsdf.inputs["Roughness"].default_value = 0.88
    return mat


def build_curved_relief_layer(name, mat, parent, y_depth, dome_x=0.045, dome_z=0.025, z_offset=0.0, seg_x=24, seg_z=24):
    """
    Create a smooth 24x24 curved 3D relief grid (1.0 x 1.0 m) facing -Y (becomes +Z in glTF Y-up).
    UVs map 1:1 to the 512x512 original artwork canvas (u: 0..1 left-to-right, v: 0..1 bottom-to-top).
    """
    bm = bmesh.new()
    uv_layer = bm.loops.layers.uv.new("UVMap")

    grid = []
    for iz in range(seg_z + 1):
        v = iz / seg_z  # 0 at bottom, 1 at top
        z = v - z_offset
        # Smooth pillow curvature along Z
        cz = math.cos((v - 0.5) * math.pi)
        row = []
        for ix in range(seg_x + 1):
            u = ix / seg_x  # 0 at left, 1 at right
            x = u - 0.5
            cx = math.cos((u - 0.5) * math.pi)
            # Bulge forward (-Y in Blender -> +Z in glTF)
            y = y_depth - (dome_x * max(0.0, cx) + dome_z * max(0.0, cz))
            row.append((bm.verts.new((x, y, z)), u, v))
        grid.append(row)

    for iz in range(seg_z):
        for ix in range(seg_x):
            v00, u00, w00 = grid[iz][ix]
            v10, u10, w10 = grid[iz][ix + 1]
            v11, u11, w11 = grid[iz + 1][ix + 1]
            v01, u01, w01 = grid[iz + 1][ix]
            # Counter-clockwise facing -Y (front)
            f = bm.faces.new((v00, v10, v11, v01))
            uvs = [(u00, w00), (u10, w10), (u11, w11), (u01, w01)]
            for loop, uv in zip(f.loops, uvs):
                loop[uv_layer].uv = uv

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()

    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    obj.parent = parent
    obj.data.materials.append(mat)
    mesh.shade_smooth()
    return obj


def main():
    clear_scene()

    avatar_root = make_empty("AvatarRoot", (0, 0, 0))
    body_pivot = make_empty("BodyPivot", (0, 0, 0), parent=avatar_root)
    head_pivot_z = 0.595
    head_pivot = make_empty("HeadPivot", (0, 0, head_pivot_z), parent=avatar_root)

    # Body-anchored relief layers (back to front along -Y)
    build_curved_relief_layer("Layer_BackpackBack", make_material("Mat_BackpackBack"), body_pivot, y_depth=0.065, dome_x=0.030, dome_z=0.020)
    build_curved_relief_layer("Layer_Body", make_material("Mat_Body"), body_pivot, y_depth=0.015, dome_x=0.055, dome_z=0.025)
    build_curved_relief_layer("Layer_Shoes", make_material("Mat_Shoes"), body_pivot, y_depth=-0.005, dome_x=0.055, dome_z=0.018)
    build_curved_relief_layer("Layer_Bottom", make_material("Mat_Bottom"), body_pivot, y_depth=-0.012, dome_x=0.062, dome_z=0.025)
    build_curved_relief_layer("Layer_Top", make_material("Mat_Top"), body_pivot, y_depth=-0.022, dome_x=0.065, dome_z=0.028)
    build_curved_relief_layer("Layer_BackpackFront", make_material("Mat_BackpackFront"), body_pivot, y_depth=-0.030, dome_x=0.065, dome_z=0.028)

    # Head-anchored relief layers (relative to HeadPivot at neck height)
    build_curved_relief_layer("Layer_HairBack", make_material("Mat_HairBack"), head_pivot, y_depth=0.045, dome_x=0.045, dome_z=0.025, z_offset=head_pivot_z)
    build_curved_relief_layer("Layer_Head", make_material("Mat_Head"), head_pivot, y_depth=-0.036, dome_x=0.072, dome_z=0.042, z_offset=head_pivot_z)
    build_curved_relief_layer("Layer_HairFront", make_material("Mat_HairFront"), head_pivot, y_depth=-0.048, dome_x=0.072, dome_z=0.042, z_offset=head_pivot_z)
    build_curved_relief_layer("Layer_Hat", make_material("Mat_Hat"), head_pivot, y_depth=-0.060, dome_x=0.072, dome_z=0.042, z_offset=head_pivot_z)
    build_curved_relief_layer("Layer_Acc", make_material("Mat_Acc"), head_pivot, y_depth=-0.070, dome_x=0.072, dome_z=0.042, z_offset=head_pivot_z)

    os.makedirs(os.path.dirname(OUT_PATH), exist_ok=True)
    bpy.ops.export_scene.gltf(
        filepath=OUT_PATH,
        export_format='GLB',
        export_yup=True,
        export_apply=True,
        export_texcoords=True,
        export_normals=True,
        export_materials='EXPORT',
    )
    size_kb = os.path.getsize(OUT_PATH) / 1024.0
    print(f"Exported {OUT_PATH} ({size_kb:.1f} KB)")


if __name__ == "__main__":
    main()
