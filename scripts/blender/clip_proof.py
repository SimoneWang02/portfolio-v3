"""A test clip: proves an action keyed in Blender plays back on the site's rig exactly (see scripts/clip-proof.mjs).

Keys every bone at three frames (rest, then two poses that bend the spine, head, a shoulder, an arm, the fingers
and a leg), exports just the skeleton and its animation to .cache/blender/clip-proof.glb, and writes where every
bone's head is at each key, in glTF scene space, to .cache/blender/clip-proof.json.

usage: node scripts/blender/run.mjs scripts/blender/clip_proof.py
"""
import json
import os
import sys

import bpy
from mathutils import Euler

sys.path.insert(0, os.path.dirname(__file__))
import common  # noqa: E402

FPS = 30
POSES = {  # frame: {bone: XYZ euler in the bone's own (local) axes, radians}
    0: {},
    10: {"Hips": (0, 0.3, 0), "Spine1": (0.1, 0.2, 0), "Neck": (0.2, -0.3, 0.1), "Head": (0.15, 0.4, -0.2),
         "LeftShoulder": (0, 0, 0.3), "LeftArm": (0.4, -0.2, 0.9), "LeftForeArm": (0, 0, 1.5), "LeftHand": (0.5, 0.3, -0.2),
         "LeftHandIndex1": (0.8, 0, 0), "LeftHandIndex2": (0.9, 0, 0), "LeftHandThumb1": (0.2, 0.4, 0.3),
         "RightUpLeg": (-0.6, 0, 0.1), "RightLeg": (1.0, 0, 0)},
    20: {"Spine": (-0.2, 0, 0.15), "Head": (-0.3, -0.5, 0.1), "RightShoulder": (0.2, 0.1, -0.25),
         "RightArm": (-0.7, 0.3, -0.4), "RightForeArm": (0.3, 0, -1.2), "RightHand": (-0.4, 0, 0.6),
         "RightHandPinky1": (1.1, 0, 0), "LeftUpLeg": (0.4, 0.2, -0.1), "LeftFoot": (0.5, 0, 0)},
}

common.reset_scene()
arm, mesh = common.import_chibi()
scene = bpy.context.scene
scene.render.fps = FPS
scene.frame_start, scene.frame_end = 0, max(POSES)

bpy.context.view_layer.objects.active = arm
bpy.ops.object.mode_set(mode="POSE")
expected = {}
for frame, pose in POSES.items():
    for pb in arm.pose.bones:
        pb.rotation_mode = "QUATERNION"
        e = pose.get(pb.name.removeprefix("mixamorig:"))
        pb.rotation_quaternion = Euler(e, "XYZ").to_quaternion() if e else (1, 0, 0, 0)
        pb.keyframe_insert("rotation_quaternion", frame=frame)
for frame in POSES:
    scene.frame_set(frame)
    # three.js strips the colon from node names ("mixamorig:Hips" -> "mixamorigHips")
    expected[frame / FPS] = {pb.name.replace(":", ""): common.to_gltf(arm.matrix_world @ pb.head) for pb in arm.pose.bones}
bpy.ops.object.mode_set(mode="OBJECT")

os.makedirs(common.OUT_DIR, exist_ok=True)
for o in scene.objects:
    o.select_set(o == arm)
glb = os.path.join(common.OUT_DIR, "clip-proof.glb")
bpy.ops.export_scene.gltf(filepath=glb, export_format="GLB", use_selection=True, export_animations=True,
                          export_animation_mode="ACTIONS", export_force_sampling=True, export_skins=False,
                          export_morph=False, export_leaf_bone=False, export_yup=True)
with open(os.path.join(common.OUT_DIR, "clip-proof.json"), "w") as f:
    json.dump({str(t): pos for t, pos in expected.items()}, f)
print(f"exported {glb}: {len(arm.pose.bones)} bones keyed at frames {list(POSES)} ({FPS} fps)")
