# threejs-cinema-shorts

A free AI-agent skill for making cinematic 3D shorts and vertical reels in **Three.js**, with **real rigged human characters built in Blender** (MPFB2 / MakeHuman). No AI video, no paid credits. Everything is code + free tools.

What you get:

- Real 137-bone rigged humans exported from Blender as `.glb` (script included)
- Film-style motion blur, bokeh depth of field, SSAO and bloom (WebGL2)
- A camera system for orbits, whip pans, crash zooms and handheld drift
- A 3D bug check that catches feet floating, clothes clipping and objects going into each other
- A renderer that outputs 1080p MP4 that plays right on iPhone and Android

## What you need to download (all free)

| Tool | Why |
| :--- | :--- |
| [Blender](https://www.blender.org/download/) 4.x or 5.x | Builds the human characters |
| [MPFB2](https://extensions.blender.org/add-ons/mpfb/) (Blender extension) | The MakeHuman character generator inside Blender |
| [MakeHuman asset packs](http://static.makehumancommunity.org/assets/assetpacks.html) | Skins, eyes, hair and clothes for the humans. Install them through MPFB2 |
| [Node.js](https://nodejs.org/) 18+ | Runs the Three.js project and renderer |
| `three`, `vite`, `playwright-core` (npm) | The 3D engine, dev server and frame capture |
| [FFmpeg](https://ffmpeg.org/download.html) | Turns rendered frames into the final MP4 |

## Install

1. Download this repo (green **Code** button → **Download ZIP**) and unzip it.
2. Inside it, copy the `threejs-cinema-shorts` folder into your agent's skills folder:
   - **Claude Code:** `~/.claude/skills/`
   - **Google Antigravity:** `~/.agents/skills/` (or your workspace's skills folder)
3. Restart your agent. Ask it something like:
   *"Use threejs-cinema-shorts to make a 20 second vertical short of two people meeting in a cafe."*

Your agent then follows the 7-step workflow in `SKILL.md`.

## What's inside

```
threejs-cinema-shorts/
  SKILL.md                                   main instructions + 12 golden rules
  references/                                deep guides the agent loads when needed
  templates/build_real_humans_blender.py     makes the rigged humans in Blender
  templates/RealHumanRig.js                  loads + poses the humans in Three.js
  templates/StudioPipeline.js                motion blur, DOF, SSAO, bloom, color grade
  templates/CinemaCamera.js                  camera moves locked to your cuts
  templates/PbrMaterials.js                  skin, eyes, hair, cloth, wood, brick materials
  templates/render_short.mjs                 renders frames + encodes the MP4
  templates/audit_3d_bugs.mjs                3D bug check sheets
  templates/phone_server.mjs                 preview the video on your phone over Wi-Fi
```

## Make your own humans

```bash
blender --background --python threejs-cinema-shorts/templates/build_real_humans_blender.py -- --out ./public/models
```

Open the script and copy the example character block to add more people (body shape, skin, hair, clothes).

---

Free skill by **Stupi9**. Share it with anyone.
