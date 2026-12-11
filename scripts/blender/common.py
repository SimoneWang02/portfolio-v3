"""Shared helpers for the chibi's Blender scripts (run them through scripts/blender/run.mjs).

Axes: glTF is Y-up, Blender is Z-up. The glTF importer turns (x, y, z) into (x, -z, y) and the exporter turns
it back, so positions here are converted with to_gltf() before being compared with three.js or the GLB.
"""
import json
import math
import os
import struct
import sys

import bpy
from mathutils import Vector

REPO = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
# the chibi before compression, with Mixamo's own skeleton only (the stages after this one add bones and parts)
BUILT_GLB = os.path.join(os.environ.get("MODEL_CACHE") or os.path.join(REPO, ".cache", "model"), "2-cuff-weights.glb")
OUT_DIR = os.path.join(REPO, ".cache", "blender")


def args():
    """The arguments after `--` on Blender's command line."""
    return sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []


def reset_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def import_chibi(path=BUILT_GLB, bone_heuristic="BLENDER"):
    """Imports the chibi GLB; returns (armature object, mesh object). (Whatever bone_heuristic aims Blender's bones
    along for display, the glTF exporter writes the original rest rotations back out.)"""
    if not os.path.exists(path):
        raise SystemExit(f"{path} not found: run npm run optimize-model first")
    bpy.ops.import_scene.gltf(filepath=path, bone_heuristic=bone_heuristic, guess_original_bind_pose=True,
                              disable_bone_shape=True)  # (else it adds a sphere mesh to draw the bones with)
    arm = next(o for o in bpy.context.scene.objects if o.type == "ARMATURE")
    mesh = next(o for o in bpy.context.scene.objects
                if o.type == "MESH" and any(m.type == "ARMATURE" for m in o.modifiers))
    return arm, mesh


def to_gltf(v):
    """Blender (Z-up) world position -> glTF (Y-up) scene position."""
    return [v.x, v.z, -v.y]


def glb_json_and_bin(path):
    """The JSON and binary chunks of a .glb (uncompressed accessors only)."""
    with open(path, "rb") as f:
        data = f.read()
    magic, _version, _length = struct.unpack_from("<III", data, 0)
    assert magic == 0x46546C67, "not a GLB"
    off, doc, bin_chunk = 12, None, None
    while off < len(data):
        clen, ctype = struct.unpack_from("<II", data, off)
        chunk = data[off + 8: off + 8 + clen]
        if ctype == 0x4E4F534A:
            doc = json.loads(chunk)
        elif ctype == 0x004E4942:
            bin_chunk = chunk
        off += 8 + clen
    return doc, bin_chunk


def joint_bind_positions(path=BUILT_GLB):
    """Each skin joint's bind position in the mesh's space, from its inverse bind matrix (rigid: -R^T t), in glTF axes.
    Returns {joint name: [x, y, z]}. (scripts/cuff-weights.mjs reads joints the same way.)"""
    doc, bin_chunk = glb_json_and_bin(path)
    skin = doc["skins"][0]
    acc = doc["accessors"][skin["inverseBindMatrices"]]
    view = doc["bufferViews"][acc["bufferView"]]
    base = view.get("byteOffset", 0) + acc.get("byteOffset", 0)
    out = {}
    for i, node in enumerate(skin["joints"]):
        m = struct.unpack_from("<16f", bin_chunk, base + i * 64)  # column-major
        t = (m[12], m[13], m[14])
        out[doc["nodes"][node]["name"]] = [-(m[r * 4] * t[0] + m[r * 4 + 1] * t[1] + m[r * 4 + 2] * t[2]) for r in range(3)]
    return out


def mesh_space(mesh_obj, world):
    """A Blender world position in the skinned mesh's own space (what joint_bind_positions() is in), glTF axes."""
    local = mesh_obj.matrix_world.inverted() @ world
    return [local.x, local.z, -local.y]


def look_at(obj, target):
    direction = Vector(target) - obj.location
    obj.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()


def setup_preview(arm, mesh, engine="CYCLES", size=(600, 800)):
    """A camera and three lights roughly like the site's (warm key from above right, cool fill, lilac rim), framing
    the whole chibi from the front. Cycles on the CPU by default: EEVEE needs a GPU context, which crashes Blender
    headless under WSL unless forced onto software GL (GALLIUM_DRIVER=llvmpipe LIBGL_ALWAYS_SOFTWARE=1)."""
    scene = bpy.context.scene
    scene.render.engine = engine
    scene.render.resolution_x, scene.render.resolution_y = size
    scene.render.film_transparent = True
    if engine == "CYCLES":
        scene.cycles.device = "CPU"
        scene.cycles.samples = 24
        scene.cycles.use_denoising = False
    world = bpy.data.worlds.new("preview") if not scene.world else scene.world
    scene.world = world
    world.use_nodes = True
    world.node_tree.nodes["Background"].inputs[1].default_value = 0.4
    # bounds of the posed mesh, in world space
    pts = [mesh.matrix_world @ Vector(c) for c in mesh.bound_box]
    lo = Vector([min(p[k] for p in pts) for k in range(3)])
    hi = Vector([max(p[k] for p in pts) for k in range(3)])
    center, height = (lo + hi) / 2, hi.z - lo.z
    cam_data = bpy.data.cameras.new("cam")
    cam_data.lens_unit = "FOV"
    cam_data.angle = math.radians(32)
    cam = bpy.data.objects.new("cam", cam_data)
    scene.collection.objects.link(cam)
    dist = height * 0.75 / math.tan(math.radians(16))
    cam.location = (center.x, center.y - dist, center.z)
    look_at(cam, center)
    scene.camera = cam
    for name, kind, energy, color, loc in [
        ("key", "SUN", 3.2, (1.0, 0.96, 0.91), (2, -4, 4)),
        ("fill", "SUN", 0.9, (0.88, 0.95, 1.0), (-3, -3, 1.5)),
        ("rim", "SUN", 2.6, (0.77, 0.71, 0.99), (-2.5, 3, 3)),
    ]:
        light = bpy.data.lights.new(name, kind)
        light.energy, light.color = energy, color
        obj = bpy.data.objects.new(name, light)
        obj.location = loc
        scene.collection.objects.link(obj)
        look_at(obj, center)
    return cam, center, height


def render(path):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    bpy.context.scene.render.filepath = path
    bpy.ops.render.render(write_still=True)
    print(f"rendered {path}")
