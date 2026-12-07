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

## Highway Traffic Fleet (`public/models/traffic-pack.glb`)

All 7 four-wheel highway traffic models belong to the same low-poly vehicle family by **Daniel Zhabotinsky** (matching `kometa-gt.glb` and `dps-patrol.glb`), normalized, decimated (~5–6.5k tris/vehicle), stripped of third-party badges/plates, split into rotating wheel axles (`Axle_F`/`Axle_R`) and live head/brake/blinker optics, and packed into one shared GLB via Blender 4.5 (`scripts/build-traffic-pack-glb.py`):

- **Modern Sedan (`sedan`):** *"Tozzo '98 - Low poly model"* by **Daniel Zhabotinsky** — Sketchfab (`https://sketchfab.com/3d-models/tozzo-98-low-poly-model-d43bb748da364af2b3f0a9348365f0fb`) — **CC BY 4.0**
- **Classic Sedan (`classic`):** *"Kiri '86 - Low poly model"* by **Daniel Zhabotinsky** — Sketchfab (`https://sketchfab.com/3d-models/kiri-86-low-poly-model-5c17c582ef9549798f694b660feea42a`) — **CC BY 4.0**
- **Full-Size Van (`van`):** *"Shvan '92 - Low poly model"* by **Daniel Zhabotinsky** — Sketchfab (`https://sketchfab.com/3d-models/shvan-92-low-poly-model-09d718c9cf72401b8534d265a06a803f`) — **CC BY 4.0**
- **Crossover SUV (`kedr`):** *"Urban '10 - Low poly model"* by **Daniel Zhabotinsky** — Sketchfab (`https://sketchfab.com/3d-models/urban-10-low-poly-model-2866efdfa943484391ef8313768e074d`) — **CC BY 4.0**
- **Stretch Limousine (`limo`):** *"Carter '98 - Low Poly Model"* by **Daniel Zhabotinsky** — Sketchfab (`https://sketchfab.com/3d-models/carter-98-low-poly-model-3af773617c7f481da2ba5d307412ce35`) — **CC BY 4.0** *(modifications: cleanly stretched +1.25 m across the center cabin section into a 6.3 m stretch limousine)*
- **Cargo Box Truck (`truck`):** *"LCT 3000 '07- Low poly model"* by **Daniel Zhabotinsky** — Sketchfab (`https://sketchfab.com/3d-models/lct-3000-07-low-poly-model-3be03b6a43aa41898c9ca806b8787052`) — **CC BY 4.0** *(modifications: separated metallic cab from painted-aluminum cargo box, added side Russian carrier logo planes and rear safety chevron)*
- **Recovery Tow Truck (`tow`):** *"Lightbody '90 MD Tow Truck - Low poly model"* by **Daniel Zhabotinsky** — Sketchfab (`https://sketchfab.com/3d-models/lightbody-90-md-tow-truck-low-poly-model-5cba208001c64e8ea164f89e4dde91e7`) — **CC BY 4.0** *(modifications: added amber roof warning lightbar and rear reflective chevron)*
- **Seasonal Sportbike (`moto`):** *"Cagiva v593"* by **Yudha Mfr** — Sketchfab (`https://sketchfab.com/3d-models/cagiva-v593-c700e7c131454303b3a87d7a264e7252`) — **CC BY 4.0** *(modifications: normalized to 2.12 m metric scale and `+Z` forward orientation, separated spinning open 3-spoke front/rear wheel axles with brake rotors and tires, added flush headlight/LED taillight/amber blinkers/Russian plate, added sculpted crouched rider in satin charcoal moto leather and metallic helmet)*
