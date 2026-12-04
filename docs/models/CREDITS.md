# 3D Model Credits & Licensing (`doroga`)

## Hero Vehicle — «Комета GT — Absolut Motorsport» (`public/models/kometa-gt.glb`)
- **Base Mesh:** *"Saba V12 '95 - Low poly model"* by **Daniel Zhabotinsky**
- **Source:** Sketchfab (`https://sketchfab.com/3d-models/saba-v12-95-low-poly-model-3ab977050c334c13b6abb5de078b4957`)
- **License:** **CC BY 4.0** (Creative Commons Attribution 4.0 International — commercial use & derivative adaptation permitted with attribution)
- **Modifications:** Normalized to real-world metric scale and `+Z` forward orientation in Blender 4.5 (`scripts/build-kometa-glb.py`); separated and pivoted all 4 wheels and calipers for independent steering/spinning; removed third-party emblems; repainted body to pearl-white clearcoat with «Абсолют Страхование» motorsport livery & emblems; split front/rear blinkers into independent left/right emissive groups; added recessed mid-engine solar-cell deck panel and `ДРГ 001` license plate; optimized textures to 512px WebGL mobile budget.

## Patrol Vehicle — Russian ДПС Cruiser (`public/models/dps-patrol.glb`)
- **Base Mesh:** *"Illinois '90 Police cruiser - Low poly model"* by **Daniel Zhabotinsky**
- **Source:** Sketchfab (`https://sketchfab.com/3d-models/illinois-90-police-cruiser-low-poly-model-dc81625478a744649b210c7f248b0b6a`)
- **License:** **CC BY 4.0** (Creative Commons Attribution 4.0 International — commercial use & derivative adaptation permitted with attribution)
- **Modifications:** Normalized to real-world metric scale and `+Z` forward orientation in Blender 4.5 (`scripts/build-dps-glb.py`); removed third-party badges and US plates; repainted to Russian ДПС white-and-cobalt livery with Russian blue patrol plates; split roof lightbar into live flashing red/blue LED blocks; merged static meshes by material (7 draw calls) and optimized textures to 512px WebGL budget.

## Patrol Inspector — Russian ДПС Officer (`public/models/dps-officer.glb`)
- **Base Mesh:** *"Police"* by **Alihan**
- **Source:** Objaverse / Sketchfab (`objaverse:8f939bfdf22f476d91f480f4d6f5d72a`)
- **License:** **CC BY 4.0** (Creative Commons Attribution 4.0 International — commercial use & derivative adaptation permitted with attribution)
- **Modifications:** Posed right arm and closed fist in Blender 4.5 (`scripts/build-dps-officer-glb.py`) to hold a newly modeled black-and-white striped Russian ДПС traffic baton; normalized height to `1.82 m` grounded at `Z=0`; tailored a form-fitting Russian ДПС neon-lime high-visibility reflective vest with silver retro-reflective stripes and front zipper over the dark navy uniform shirt; decimated torso mesh and downscaled embedded textures to 512px WebP for WebGL mobile performance.
