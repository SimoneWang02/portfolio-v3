"""Checks Blender reads the chibi the way three.js does, renders a preview, and exports the FBX for Mixamo.

1. Every bone's rest head, in the mesh's space, must sit on its joint's bind position from the GLB's inverse bind
   matrices: then a pose or action made here lands on the same skeleton the site animates.
2. .cache/blender/smoke-front.png: a front preview (Cycles on the CPU).
3. .cache/blender/chibi-for-mixamo.fbx: the rigged chibi with its textures embedded, for uploading to mixamo.com
   (its mixamorig skeleton, so Mixamo's clips come back on the chibi's own bones and proportions).

usage: node scripts/blender/run.mjs scripts/blender/smoke.py
"""
import os
import sys

import bpy

sys.path.insert(0, os.path.dirname(__file__))
import common  # noqa: E402

common.reset_scene()
arm, mesh = common.import_chibi()
binds = common.joint_bind_positions()

# 1. rest heads vs bind positions
height = max(v[1] for v in binds.values()) - min(v[1] for v in binds.values())
worst, worst_name, missing = 0.0, None, []
for name, want in binds.items():
    bone = arm.data.bones.get(name)
    if bone is None:
        missing.append(name)
        continue
    got = common.mesh_space(mesh, arm.matrix_world @ bone.head_local)
    err = max(abs(g - w) for g, w in zip(got, want))
    if err > worst:
        worst, worst_name = err, name
print(f"{len(binds)} joints, {len(arm.data.bones)} bones; worst rest-head error {worst / height:.2e} of the skeleton's "
      f"height ({worst_name})")
if missing:
    raise SystemExit(f"bones missing in Blender: {missing}")
if worst / height > 1e-5:
    raise SystemExit("Blender's rest pose doesn't match the GLB's bind pose")

# 2. preview
common.setup_preview(arm, mesh)
common.render(os.path.join(common.OUT_DIR, "smoke-front.png"))

# 3. FBX for Mixamo: just the armature and mesh, no leaf bones (Mixamo doesn't want them), textures embedded
fbx = os.path.join(common.OUT_DIR, "chibi-for-mixamo.fbx")
for o in bpy.context.scene.objects:
    o.select_set(o in (arm, mesh))
bpy.ops.export_scene.fbx(filepath=fbx, use_selection=True, object_types={"ARMATURE", "MESH"},
                         add_leaf_bones=False, path_mode="COPY", embed_textures=True, bake_anim=False)
print(f"exported {fbx} ({os.path.getsize(fbx) / 1e6:.1f} MB)")
