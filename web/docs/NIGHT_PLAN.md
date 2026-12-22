# Night plan: making the night look like real Indian Railways photos

Status: **N1–N9 built** (2026-12-22, owner: "Night improvements"). It replaces the old night with Rich scenery; Classic scenery and Ultra Low keep the old one.

Built differently from the plan, or left out:
- N4: the beam is shaped by a formula in the shader instead of a painted light picture, so it costs no texture and also runs on Low. No red/green signal streak
  on the rails; WAP-7/WAG-9 still show one headlight star, not two lamps.
- N5: no light patch on platforms (the lit floor covers it), and coach windows themselves keep their old brightness.
- N7: lamps draw out into streaks on wet ground and wet rails shine more; no drifting noise in the fog beam.
- N8: no reflection in the windscreen.
- N9: crossing lamps came with the new level crossing; street lamps are all still orange.
- Tunnel walls are still very dark (row 11).

Measured on an M4, uncapped, Medium, night, old and new run in turn (other programs were busy, so read these as "no clear difference"): NDLS cab 147 → 137 FPS,
NDLS platform 128 → 126, train side 184 → 188, GZB cab 175 → 210. +2 draw calls. Not measured on a weak laptop.

## 1. In plain words

At night a picture is made by its lamps. The game already has the lamps, but most of them only draw a *glowing dot*:
they do not light up the things around them. So a platform is black with bright dots, a coach has bright windows but
the ground beside it stays black, and an approaching train is a tiny spark instead of a blinding light.

Real lamps are costly in a browser game: every extra light makes every lit pixel slower to draw. So this plan
adds **no new real lights**. It uses cheap tricks: a little extra glow added to the surfaces that a lamp would light,
and soft patches of light painted on the ground.

How it was checked: Delhi Mainline and Bhor Ghat, graphics **Medium**, 1280 × 720, night, in clear, fog and rain, next to
photos found through Bing Images and Wikimedia Commons (§7). Costs marked "est." are estimates, not measurements.

## 2. What is wrong now, most noticeable first

| # | In the game now | What photos show | Why it happens |
| --- | --- | --- | --- |
| 1 | **Far lamps vanish.** From the cab, the signal 400 m ahead cannot be seen, and at 100 m it is a small dot. An oncoming train's headlight cannot be seen at about 620 m and is a faint speck at 200 m (S1, S2, S3) | The headlight is the brightest thing in the picture, a large white star even far away (P1, P2) | A glow has a fixed size in metres. A 1.3 m signal glow at 400 m is under 2 pixels wide, and its bright centre is under 1 pixel |
| 2 | **Stations are black under the roof.** Pillars, stalls, roof, building walls and the side of the train are black; only small round pools on the floor are lit (S4, S5) | Platforms are evenly lit in cool white. Roof steel, pillars, stalls and the coach paint are all easy to see, and the floor shines (P3, P4, P5) | The tube lights are glow dots plus floor discs. Nothing tells the walls, roof or coaches that a lamp is near |
| 3 | **The headlight is a small bright patch with a hard edge.** Sleepers glow white, but the **rails stay black**. On a curve the patch falls beside the track (S6, S7) | A soft wide spread near the loco, a long reach, and rails that shine as two bright lines (P1, P6) | One narrow cone (about 11° each side) with one even brightness. The shiny rail heads mirror the light away from the driver |
| 4 | **Lit coaches light nothing.** Bright windows, black ballast below, black coach sides (S8) | Coach windows are softer and yellower, and nearby ground and platform pick up some light (P7; the ground light is partly an assumption, §6) | Windows only glow; there is no light patch beside the train |
| 5 | **The beam looks like a loose patch of mist.** From the side it starts metres in front of the loco (S9). In fog the scene stays dark and clear, with stars showing (S10) | In fog the light is a thick glowing cone starting at the lamp, and the whole air is lit (P2, P8) | The beam fades in over its first 20 %. The fog colour is nearly black at night, and stars are only dimmed |
| 6 | **The sky is flat.** Visible bands of grey, the same everywhere, a sharp black line where the land ends, a plain white moon about five times too wide (S11) | City skies glow orange-brown or grey near the ground and get darker higher up (P1, P3) | A two-colour blend with no fine noise. Nothing brightens the sky over a town |
| 7 | **Coach view with "Owner's model" interiors: the window turns milky at night**, so you cannot see out (S12). This is a **bug** | You see the dark outside with a faint reflection of the lit coach | The same glass is told to glow for people outside, even when you sit inside |
| 8 | **Cab walls look blue**, as if moonlit, even at a dark spot. The windscreen never reflects anything (S6) | The cab is almost black; only the dials, lamps and screens show (P9) | The moon and sky light also reach the cab walls |
| 9 | **Towns: every window is the same hard white.** The level-crossing cabin has no lamp and the gate area is dark. Vehicle lamps do not light the road (S13) | Mixed warm and cool windows, bright shops, gate area lit, red gate lamps, headlights on the road (P10) | Few colours, all very bright. Vehicles have glow dots only |
| 10 | **Rain at night looks dry.** The platform and rails do not reflect anything (S14) | Long shiny streaks of light on wet platforms (P4, P11) | Rain only darkens the soil |
| 11 | **Tunnels:** a sharp-edged round spot; the walls and the coach window are pure black (S15) | Not compared with photos | Same narrow cone as 3 |

Already good, leave alone: orange street lamps, amber coach-position boards, lit name boards near the headlight, people lit near
lamps, the green driver display, and the flashing tail lamp.

## 3. Steps, in the order I suggest

Effort: S = small, M = medium, L = large. "Calls" = extra draw calls (est.). Low and Medium use the same method unless noted.

### N1 · Signals and headlights visible from far away — EASY WIN, do first
- **Change:** a glow never shrinks below a few pixels. Bigger lamps keep a bigger minimum (headlight about 10 px, signal
  about 8 px, marker lamps about 3 px), and fog still hides them.
- **Technique:** one new `uMinPx` value in the glow vertex shader, multiplied by the lamp's own size and by "how dark it is".
  Switched on only for signals and trains, **not** for street or platform lamps: in a trial those merged into one bright blob.
- **Files:** `world/glow.js`, `components/Environment/Signals.jsx`, `components/Train/Train.jsx` (the `others` lamp layer).
- **Cost:** 0 calls; a few extra steps per lamp corner. Effort S. Risk: low (glows showing too strongly far away).
- **Check:** cab at s = 6150 (signal at 6550) and an oncoming train at 600 m. The red, yellow and green must be tellable apart.
- **Tried:** a temporary change in my own browser tab, no files edited. The far lamps became visible (T1).

### N2 · Fix the milky coach window — EASY WIN (bug) — BUILT 2026-12-22 (`models/soloMaterials.js`; the LHB, Utkrisht and Vande Bharat saloons are now lit too)
- **Change:** glass glows only when seen from outside. From inside: clear dark glass, with a weak warm tint as a fake reflection.
- **Technique:** in Coach and Door view set the glow of `insideGlass` to about 0.03 (that code already changes its opacity
  there), and restore it on leaving. The coach you sit in is drawn on its own, but check whether it shares this glass with
  the other coaches; if so, give it its own copy.
- **Files:** `components/Train/Train.jsx`. **Cost:** 0 calls. Effort S. Risk: low.
- **Check:** Coach view, interior "model", LHB and ICF. Vande Bharat always uses its model interior and must be checked too.

### N3 · Stations that are really lit — BIGGEST IMPROVEMENT
- **Change:** roof underside, pillars, stalls, walls and floor get even cool-white light under the roof, warmer pools under
  outdoor masts, and slightly brighter spots near each tube.
- **Technique:** when the station is built, store one "lamp light" number per corner of the geometry (1 under the roof, less
  outside, 0 on top of the roof and on the far side of the building). The shader adds `surface colour × lamp light × night`.
  Lower the floor pools so the floor is not lit twice. Tint tubes cool white, keep some older warm ones by station type.
- **Files:** `world/stationBuild.js`, `world/modelBuilder.js` or `world/geometry.js` (carry the extra number),
  `components/Stations/Station.jsx`, `world/stationBuildings.js`.
- **Cost:** 0 calls; one number per corner and one multiply-add per pixel. Effort M. Risk: medium (light leaking through
  walls or onto the roof top; large flat boxes have few corners, so keep the light even along the roof).
- **Check:** NDLS platform 1 (`view(262,3.2,2.9,330,7.5,1.8)`), GZB, a country halt, one signature station. The clock and boards stay readable.
- **Tried:** a rough version in my tab: pillars, stall, building and floor became clear at once (T2). The roof and the train stayed black, so N5 is needed too.

### N4 · A believable headlight, with shining rails
- **Change:** hot centre, soft wide spread, longer reach, no hard edge; two lamps side by side on WAP-7 and WAG-9; the two rails
  shine towards the driver; the lamp dazzles more when you stand in the beam.
- **Technique:** keep the **one** existing light. Widen it and shape it with a small painted light picture (`spotLight.map`,
  drawn on a canvas). Three.js 0.187's code uses that picture even without shadows; **confirm on Low first**. If it fails, shape the
  light in the shader. Rail shine = a small extra term on the rail-head material, strongest at a flat viewing angle, using the
  headlight position. The nearest signal's colour can use the same term for a red or green streak.
- **Files:** `components/Train/Train.jsx`, `world/glow.js` (beam), `components/Track/TrackRoute.jsx` (rail head only).
- **Cost:** 0 calls. The light picture adds one texture read to every lit pixel at night, so it is the **costliest item here**: leave
  it off on Low and Ultra Low. Rail heads cover few pixels. Effort M. Risk: medium (Low speed; one shader rebuild when night starts).
- **Check:** cab at s = 5000 (straight), s = 1000 (curve), a tunnel (Bhor Ghat s = 6880 and 7000), all locos. Signs must not turn pure white.

### N5 · Light from the train and on the train
- **Change:** soft yellow patches on ballast or platform below lit windows; coach sides catch station light while standing under a
  roof; window glow slightly softer and uneven, with a few dark windows.
- **Technique:** (a) one shared set of flat light patches, one per coach side, using the existing pool shader; it moves with the
  coaches, for the player's train and trains nearby. (b) One "station light" number per coach, set from how much of it is
  under a roof, added in the coach shader.
- **Files:** `components/Train/Train.jsx`, `world/glow.js`, a few lines in `Station.jsx` (publish the lit platform spans).
- **Cost:** +1 call. Low: patches for the player's train only. Effort M to L. Risk: medium (patches floating on bridges or
  sloping ground: hide them on bridges, and set their height from platform or formation).
- **Check:** open line, platform, bridge, tunnel, curve; coach and door views.

### N6 · Sky, horizon glow and darkness — part is an EASY WIN
- **Change:** (a, easy) no bands, correct moon size with faint grey marks, stars gone in fog and fewer near the ground; (b) a warm glow
  over towns, a dark sky in open country; (c) the black line at the horizon softened; the ground a little less green.
- **Technique:** all inside the existing sky shader: tiny noise against bands, and one glow colour and strength
  set from how close the player is to towns and big stations (changes slowly). Not a brighter scene overall: darkness between lamps is right.
- **Files:** `components/Environment/Atmosphere.jsx`, `world/environment.js`.
- **Cost:** 0 calls; a few sums per sky pixel. Effort S for (a), M for (b) and (c). Risk: low. The fog colour must keep matching the horizon colour, or far objects show an edge.
- **Check:** Delhi centre, open line, Konkan or Bhor Ghat; the sky looking both towards and away from town.

### N7 · Night fog, beam and wet shine
- **Change:** in fog the beam starts at the lamp and is thick, lamps get wide halos, the air near a station or street is lit; in rain,
  platforms and rails show long light streaks.
- **Technique:** re-shape the existing beam cone (no late fade-in, softer edges, noise that drifts slowly); a lighter fog colour near
  lamps, from the N6 town value; for rain, stretch and brighten the floor pools towards the camera and strengthen the rail term from N4.
- **Files:** `world/glow.js`, `world/environment.js`, `components/Train/Train.jsx`, `components/Stations/Station.jsx`.
- **Cost:** 0 calls, but see-through layers cost pixels in cab view: shorter beam on Low. Effort M. Risk: medium (a beam in front of
  the cab camera can hide signals; keep it weak there). **After N4 and N6.**
- **Check:** fog and rain, cab and trackside; signals must still be readable; the 75 km/h fog rule unchanged.

### N8 · Cab at night
- **Change:** cab walls nearly black with the cab light off; dials with a soft backlight; faint reflection of the desk in the windscreen when the cab light is on.
- **Technique:** lower the outside light on the cab material by night; dim the painted dials in the canvas; one weak, see-through
  copy of the instrument picture on the windscreen, only while the cab light is on.
- **Files:** `components/Train/Train.jsx`, `components/Train/CabInterior.jsx`, `components/Train/cabDisplays.js`.
- **Cost:** 0 calls, +1 only with the cab light on. Skip the reflection on Low. Effort S to M. Risk: low (levers must stay findable: test with K on and off).

### N9 · Towns, crossings and road
- **Change:** window colours from warm bulb to cool tube, dimmer on average, some with curtains; lit shop fronts; a lamp at the gate
  cabin and red lamps on the barrier; a light patch in front of vehicles; some street lamps white instead of orange.
- **Technique:** the window colour already comes from a number per window in the shader: only its table changes. Gate lamps join the
  existing glow and pool sets. Vehicle patches = one extra shared set, nearest vehicles only.
- **Files:** `world/sceneryAtlas.js`, `components/Environment/Scenery.jsx`, `components/Environment/Road.jsx`.
- **Cost:** 0 calls for windows and gate, +1 for vehicle patches (off on Low). Effort: windows S (**easy win**), rest M. Risk: low.

**Not recommended:** a full-screen "bloom" effect. It re-draws the whole picture several times per frame, which hurts weak laptops most, and N1 to N7
give a similar feel for much less. Also no real lights for street lamps, platforms or other trains.

## 4. What must stay the same by day

- Every new term is multiplied by a night value that is **exactly 0** in Morning and Afternoon. Evening has `night: 0.35` and
  lamps at 75 %, so use a value that starts above 0.5: then Evening is unchanged too.
- Day fog and day rain already switch lamps on (60 %), so N1, N5 and N7 must use the night value, **not** the lamp value.
- Classic scenery, stations and people, and Ultra Low, keep today's night. Suggested: one setting for the whole plan (question 1).
- No change to signals, rules, sound, physics or timetable. No new files to download, no new packages.
- Proof for each step: the same camera at Morning, Afternoon and Evening, before and after, must match.

## 5. Which steps can be built at the same time

| File | Steps |
| --- | --- |
| `Train.jsx` | N1, N2, N4, N5, N7, N8 |
| `glow.js` | N1, N4, N5, N7 |
| `Station.jsx` | N3, N5, N7 |
| `environment.js` | N6, N7 |
| `stationBuild.js` / `stationBuildings.js` | N3 |
| `TrackRoute.jsx` | N4 |
| `Atmosphere.jsx` | N6 |
| `CabInterior.jsx`, `cabDisplays.js` | N8 |
| `sceneryAtlas.js`, `Scenery.jsx`, `Road.jsx` | N9 |

- **One after another:** N1 → N2 → N4 → N5 → N8 → N7 (all edit `Train.jsx`).
- **Safe side by side:** N3, N6 and N9 with each other and with N1, N2, N4 or N8. N5 waits for N3; N7 waits for N3, N4, N5 and N6.
- New platforms, bridges, crossings and coaches are also being planned. They touch the station, `Road.jsx` and `Train.jsx`
  files, so do not run them at the same moment as N3, N9 or the `Train.jsx` steps.

**Measured before the work** (Medium, night, draw calls / triangles): cab at NDLS 195 / 1.54 M; cab on open line s = 5000 162 / 1.02 M;
NDLS platform 203 / 2.37 M; GZB platform 185 / 2.15 M; crossing LC-41 171 / 1.20 M; coach view 191 / 1.44 M; Bhor Ghat tunnel cab 96 / 0.73 M;
Low, cab at s = 5200 123 / 1.27 M. The whole plan should add at most **+3 calls** (est.). Frame rate was not measured, because other work was using the graphics chip.

## 6. Facts, assumptions and open points

- RDSO has a draft specification for a **twin-beam LED headlight** for electric locos and EMUs, up to 100 W (F1). An older one is a
  twin 24 V halogen lamp (F2). I saw both only as search summaries: RDSO's site refused the full documents. So **reach, beam angle and lamp colour here are game assumptions**.
- By a search summary of the General Rules (GR 4.14), a train at night needs an electric headlight and two white marker lamps, and the
  headlight has a dimmer (F3). **Idea for later:** a "dim" position for the L key. Read the full rule first.
- A circular on station lighting levels is quoted online as roughly 100 to 150 lux under roofs and 30 to 50 lux on open platforms (F4). The copy is
  garbled, so treat this only as "covered is about three times brighter than open".
- Light from coach windows on the ballast is an **assumption**: no clear Indian photo of it was found.
- Phone photos brighten dark areas. Aim a little darker than the photos.
- Not checked: Ultra Low, High, Classic scenery, other routes at night, lightning, guard's lamp, Vande Bharat interior at night, real weak hardware.
- Developer note: after `Train.jsx` is hot-reloaded, the headlight can point at the wrong place until the page is reloaded (the light keeps
  its old target). It happened once while files were being edited, and never after a fresh load. Reload before judging N4.

**Questions for the owner**
1. One switch "Night: Classic / Realistic" for the whole plan, or simply replace the old night?
2. Start with the two easy wins, N1 and N2, then N3?
3. Should Delhi, Mumbai and Chennai get a stronger city sky glow than small towns (N6)?

## 7. Photo and fact sources (links only; nothing was copied into the project)

- P1 WAP-7 and other headlights at night: https://www.youtube.com/watch?v=yeYThKK_46c , https://www.youtube.com/watch?v=LKbsVCYfNCY
- P2 Train at a station on a foggy night, Malda: https://www.dreamstime.com/train-stopped-empty-railway-station-night-indian-stations-platform-look-different-foggy-winter-no-commuters-malda-image190203884
- P3 Station platform at night: https://www.pexels.com/photo/night-view-of-indian-railway-station-platform-30439434/ , https://www.picxy.com/photo/384295/
- P4 Coach sides and shiny floor under the roof: https://www.istockphoto.com/photo/indian-railway-station-at-night-gm526277276-92562455
- P5 Commons: https://commons.wikimedia.org/wiki/File:Bharatpur_Junction_railway_station_platform_at_night_06.jpg , https://commons.wikimedia.org/wiki/File:Puri_railway_station_at_night_10.jpg
- P6 Rails lit by a headlight (not India): https://www.dreamstime.com/approaching-train-headlight-illuminating-railroad-track-night-train-coming-down-tracks-night-its-image377666260
- P7 Coaches at night: https://www.youtube.com/watch?v=n5-J4gOBGLc
- P8 Fog: https://www.financialexpress.com/business/railways-indian-railways-train-delay-update-several-trains-running-late-due-to-dense-fog-low-visibility-in-delhi-area-3707036/
- P9 Night cab (Stockholm, not India): https://www.youtube.com/watch?v=qmdSGFB6nRs . A WAP-7 night cab thumbnail also came up in the search, but its link was not saved.
- P10 Level crossing at night: https://www.youtube.com/watch?v=qRbsoP728xM
- P11 Wet platform at night: https://wallpaperaccess.com/indian-train
- F1 https://rdso.indianrailways.gov.in/uploads/files/Draft%20revised%20spec%20of%20LED%20twin%20beam%20head%20light%20for%20electric%20loco%20and%20EMUs.pdf
- F2 https://rdso.indianrailways.gov.in/uploads/files/spec-0024(Rev_1).pdf
- F3 https://irfca.org/docs/rulebook/gr-general.html
- F4 https://www.scribd.com/document/410259679/Lux-Level

The photos were judged mostly from search-result previews, not at full size.

## 8. Before-screenshots

These are temporary files on this Mac and may be cleaned up. All are in
`/Users/nibedanpati/.claude/projects/-Users-nibedanpati-Desktop-Projects-Games-bharat-rail-simulator/f3fc439a-0199-4348-a6e8-025c9ad7d5a1/tool-results/`
and each name starts with `mcp-Claude_Browser-blob-`.

| Ref | Shows | File ending |
| --- | --- | --- |
| S1 | Cab, signal 400 m ahead not visible | `1797954263495-tc5ugb.jpg` |
| S2 | Cab, oncoming train about 620 m ahead not visible | `1797953440763-53gk4y.jpg` |
| S3 | Trackside, player's loco 150 m away | `1797953060361-fghrgq.jpg` |
| S4 | NDLS platform 1, under the roof | `1797953113978-hk2mnu.jpg` |
| S5 | NDLS platforms 2 and 3 | `1797953113978-6701ka.jpg` |
| S6 | Cab, open line, clear night | `1797953032489-xermd7.jpg` |
| S7 | Cab on a curve | `1797953113978-ga8wnq.jpg` |
| S8 | Coaches, no light on the ground | `1797953032489-dx7z9p.jpg` |
| S9 | Beam from the side | `1797953060361-maz19t.jpg` |
| S10 | Fog, cab and trackside | `1797953143191-1mlb4v.jpg`, `1797953143191-octmvb.jpg` |
| S11 | Sky and moon | `1797953113978-75b7oq.jpg` |
| S12 | Milky window, model interior | `1797953196820-kmr5ey.jpg` |
| S13 | Level crossing | `1797953173075-mgggj0.jpg` |
| S14 | Rain, cab and platform | `1797953143191-3kc8aq.jpg`, `1797953143191-e520xy.jpg` |
| S15 | Tunnel mouth and inside | `1797953320319-u698ae.jpg`, `1797953360890-p5bu4e.jpg` |
| T1 | Trial of N1 | `1797954312235-zus5zm.jpg`, `1797954312235-7dbt48.jpg` |
| T2 | Rough trial of N3 | `1797954317380-qrfoir.jpg` |
