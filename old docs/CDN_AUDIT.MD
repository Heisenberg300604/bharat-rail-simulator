Bharat Rail Simulator (web/) — Vercel CDN Limit Audit & Prevention Report

NOTE

Read-only audit: No project files were modified during this investigation. All measurements were collected directly from web/ source files, public/ assets, and an isolated production vite build run into a temporary scratch directory.

1. Executive Summary

A production build of web/ outputs 104 static files totaling 22.67 MiB (23.77 MB), of which 92.2% (20.90 MiB) consists of unhashed .glb 3D models and .mp3/.wav audio files copied verbatim from public/.

On a Vercel Hobby deployment (100 GB/month Fast Data Transfer, 1,000,000/month Edge Requests), the codebase currently creates a severe bandwidth and request multiplier:

No vercel.json caching headers + unhashed asset URLs: Vercel defaults to Cache-Control: public, max-age=0, must-revalidate for Vite static files. Every repeat visit or reload triggers ~87–90 Edge Requests (even 304 Not Modified responses count against the 1M/month request quota), and every deployment invalidates ETags so active players re-download ~20–22 MB.
Eager preloading of unused 3D assets on page load: Before the player even clicks Start journey, Train.jsx downloads all 9 existing locomotive and rolling-stock GLBs (10.65 MiB) plus fires 5 HEAD requests (including a guaranteed 404 for the missing wap5.glb).
Eager preloading of all 69 audio/JSON files on Start: Clicking Start journey triggers audioEngine.js to fetch all 69 audio and JSON files (8.54 MiB) at once—including unused weather, time-of-day, uncompressed .wav horns, and a duplicate audio loop that is decoded and immediately discarded.
No CDN compression on .glb files: Vercel's edge CDN does not auto-compress model/gltf-binary (.glb) responses, so 11.94 MiB of .glb payloads transfer raw over the wire.
Quota Exhaustion Math (Vercel Hobby Plan)
Scenario	Cost per session	Monthly Hobby Limit	Threshold to hit limit
Full cold/uncached session (boot + Start)	~20.6–22.0 MB wired	100 GB Fast Data Transfer	~4,545–4,850 sessions/month (~150/day)
Title-screen bounce (never clicks Start)	~11.7 MB wired	100 GB Fast Data Transfer	~8,540 loads/month (~285/day)
Cached returning session (304 revalidation)	~87–90 requests	1,000,000 Edge Requests	~11,110 sessions/month (~370/day)
2. Verified Asset & Network Inventory
2.1 Production Build Breakdown (npx vite build)
Category	Files	Raw Size	Gzipped Size	Vercel CDN Compression
3D Models (.glb)	10	12,521,148 B (11.94 MiB)	8,669,082 B (if gzipped)	None (model/gltf-binary served raw)
Audio (.mp3 — 67 files)	67	8,405,528 B (8.02 MiB)	8,290,406 B	None (already compressed)
Audio (.wav — 2 files)	2	745,446 B (728.0 KiB)	708,608 B	Uncompressed PCM
JS Bundle (index-*.js)	1	1,821,841 B (1.74 MiB)	552,018 B (539.08 kB)	Auto Brotli/Gzip
Social / PWA Icons	4	149,652 B (146.1 KiB)	—	None (JPEG/PNG)
JSON manifests (.json)	3	67,806 B (66.2 KiB)	12,800 B	Auto Brotli/Gzip
CSS Bundle (index-*.css)	1	29,177 B (28.5 KiB)	7,178 B (7.01 kB)	Auto Brotli/Gzip
Docs/Licenses in public/	12	26,175 B (25.6 KiB)	9,830 B	Auto Brotli/Gzip
HTML/Manifest/Robots/Sitemap	4	5,600 B (5.5 KiB)	2,250 B	Auto Brotli/Gzip
Total dist/	104	23,772,973 B (22.67 MiB)	—	~20.6–22.0 MB over the wire per full cold run
2.2 Session Request Lifecycle
2.3 Detailed GLB Footprint (web/public/assets/models/)

All 10 .glb files already use EXT_meshopt_compression and KHR_mesh_quantization, and most textures use EXT_texture_webp, yet several assets remain very large for web delivery:

Model File	Disk Size	Triangles	Embedded Images	When Downloaded Today
wap7.glb	2,882,284 B (2.75 MiB)	131,326	12 WebP (~603 KB total; ~2.2 MB mesh)	Eagerly on boot (default loco)
wap4.glb	1,847,688 B (1.76 MiB)	149,165	1 WebP (313 KB)	Eagerly on boot (even when unused)
wcam1.glb	1,795,704 B (1.71 MiB)	152,551	2 WebP (293 KB)	Eagerly on boot (even when unused)
wag9.glb	1,740,992 B (1.66 MiB)	104,768	12 WebP (~600 KB)	Eagerly on boot (used by AI freight)
station-building.glb	1,353,704 B (1.29 MiB)	1,911	3 WebP (1,280 KB / 95% of file)	On routes with halt/crossing stations
icf-blue.glb	847,352 B (827.5 KiB)	77,070	3 tiny PNGs	Eagerly on boot
btpn.glb	796,292 B (777.6 KiB)	38,619	1 WebP (6 KB)	Eagerly on boot (even on passenger runs)
lhb-red.glb	706,164 B (689.6 KiB)	63,949	3 tiny PNGs	Eagerly on boot
bvzi.glb	294,252 B (287.4 KiB)	28,932	2 WebP (15 KB)	Eagerly on boot
bcna.glb	256,716 B (250.7 KiB)	25,050	0	Eagerly on boot (even on passenger runs)
3. Root Causes Identified in Codebase
RC-1 (Critical): Zero HTTP Caching Configuration + Unhashed Public Assets
Evidence: No vercel.json exists in Rail_Sim or web. Furthermore, vite.config.js uses Vite defaults without assetsDir separation, so Vite outputs hashed bundles to /assets/index-*.js and /assets/index-*.css while copying all 101 unhashed files from public/assets/ into the exact same /assets/ path.
Impact:
Without vercel.json, Vercel serves all files (even Vite's content-hashed JS/CSS!) with Cache-Control: public, max-age=0, must-revalidate.
Every reload or return visit sends ~87–90 conditional requests (304 Not Modified), consuming Edge Requests at ~90× page-view rate.
Because CLAUDE.md specifies deploying straight from main, every push regenerates Vercel ETags for every file in public/assets/, forcing returning players to re-download up to ~20–22 MB even when models and audio have not changed.
Mobile and in-app WebViews (WhatsApp, X/Twitter, Discord—specifically targeted by og:image in index.html) frequently evict large uncached/revalidated binary assets across sessions, multiplying Fast Data Transfer.

WARNING

Avoid the /assets/(.*) header trap: Because both Vite-hashed bundles (/assets/index-*.js) and unhashed static assets (/assets/models/*, /assets/audio/*) share /assets/, blindly setting max-age=31536000, immutable on /assets/(.*) in vercel.json would permanently pin stale .glb, .mp3, and .json files in users' browsers if you ever update an asset without renaming it.

RC-2 (Critical): Eager Loading of All Locomotives & Freight Stock on Boot + Guaranteed 404
Evidence: App.jsx mounts <GameCanvas /> immediately during screen === 'loading'. Inside GameCanvas.jsx, <Train /> mounts unconditionally and runs three useEffect hooks on boot:
Train.jsx:419-438 loops over all 5 keys in LOCOMOTIVES (wap7, wag9, wap5, wap4, wcam1), firing 5 HEAD requests and downloading all 4 existing locomotive GLBs (7.88 MiB). wap5.glb does not exist on disk, producing a guaranteed uncacheable 404 HEAD request on every visit.
Train.jsx:444-455 loops over COACH_TYPES and eagerly downloads bvzi.glb, bcna.glb, and btpn.glb (1.28 MiB), even though bcna.glb and btpn.glb are unused unless the player chooses freight consists.
Train.jsx:473-544 eagerly downloads icf-blue.glb and lhb-red.glb (1.48 MiB).
Extra remount multiplier: In GameCanvas.jsx:74, toggling quality between low and medium/high changes key={quality.antialias ? 'aa' : 'no-aa'}, remounting <Train />. While loadMergedModel's module Map keeps GLBs in JS memory, fetch(locoUrl(id), { method: 'HEAD' }) has no memoization and re-fires all 5 HEAD requests on remount.
RC-3 (High): Monolithic Audio Preload (69 Requests, 8.54 MiB) + Uncompressed WAVs & Dead Assets
Evidence: Clicking Start journey calls audioEngine.init() -> loadSamples() (audioEngine.js:366-501), which unconditionally fetches:
35 rail files + rail/sounds.json (46,162 B of mostly unused "qc", "processing", "notes", "excerpt" metadata).
1 discarded duplicate recording: rail/sounds.json includes both roll-ext-fast.mp3 (201.43 KB) and roll-ext-fast-b.mp3 (163,213 B), both with recordedSpeedKmh: 100. loadRail() fetches and decodes both, then immediately removes one at audioEngine.js:436 (list.splice(i, 1)).
Uncompressed .wav horns: horns.json serves horn-kerala.wav (392,568 B) and horn-rajasthan.wav (352,878 B) as raw PCM WAVs (728.0 KiB total), plus AUDIO_FILES.horn also fetches horn-india.mp3 (132,118 B).
Condition-specific ambience fetched unconditionally: rain-loop.mp3 (393 KB), rain-roof.mp3 (384 KB), thunder-1.mp3 (188 KB), thunder-2.mp3 (248 KB) (~1.21 MB total) are fetched even when weather is clear; night-insects.mp3 (421 KB) is fetched at noon; and 11 ambience loops run regardless of ambience: 'off'.
Unused files deployed in public/: ambience/lc-bell-crossing.mp3 (220,449 B) and ambience/guard-whistle.mp3 (21,381 B) are unreferenced in audioManifest.js, alongside ambience/sounds.json (20,474 B) and 12 .md/.txt credit/license files (26,175 B).
Duplicate JSON fetch: PauseMenu.jsx:9-23 maintains its own hornListCache and re-fetches horns.json when opening Pause, separate from audioEngine.horns.
RC-4 (High): Heavy Individual Assets & Monolithic JS Bundle
station-building.glb is 1.35 MB for only 1,911 triangles because it embeds 3 large WebP textures (296 KB + 324 KB + 660 KB = 1,280 KB).
wap7.glb (2.88 MB), wap4.glb (1.85 MB), and wcam1.glb (1.80 MB) carry 105k–153k triangles each without lower-poly web variants.
vite build produces one 1,821.84 kB JS bundle (539.08 kB gzipped) containing all 6 routes, indiaNetwork.js (71.15 KB), DerailmentSite.jsx, driverSchool.js, and all interior builders upfront.
RC-5 (Medium): Path & Crawler/Bot Hygiene
vite.config.js sets base: './', while index.html and site.webmanifest reference root-relative /favicon.svg, /icon-192.png, /site.webmanifest (fine at /, inconsistent if deployed to a subfolder or hit on an unknown path).
robots.txt allows all crawlers across / without disallowing /assets/.
@vercel/analytics (<Analytics /> in main.jsx) counts against Vercel Hobby's 50,000 Web Analytics events/month cap separately from the CDN (reaching it pauses analytics, not the site, though it adds /_vercel/insights/* requests).
4. Prevention & Remediation Roadmap

The prevention options below are ordered from fastest / highest ROI to structural architecture fixes. Combining P0 + P1 cuts both CDN transfer and Edge Requests dramatically within Vercel; adding P2 eliminates ~95% of Vercel CDN bandwidth entirely.

Tier	Action	Est. Cold Transfer Saved	Est. Repeat Transfer Saved	Est. Edge Requests Saved
P0	Add vercel.json caching + separate Vite assetsDir + Service Worker cache	—	~95–99% (0 B for cached assets)	~95% (eliminates 304 floods)
P1	Lazy-load GLBs/audio, remove HEAD/404s, compress WAVs, strip dead files	~8–11 MB/visit (down to ~10–12 MB)	Compounding	~25–45 reqs/visit
P2	Host /assets/models & /assets/audio on Cloudflare R2 (zero egress)	~19–21 MB/visit off Vercel (~96%)	~100% of binary assets off Vercel	~80+ reqs/visit off Vercel
P3	Texture downscaling + GLB decimation + Vite import() code splitting	~3–5 MB additional	Compounding	Smaller JS chunk reloads
P0: Fix HTTP Caching Immediately (Stops 304 Floods & Repeat Downloads)
Separate Vite's hashed output from unhashed public/ assets: In vite.config.js, set build: { assetsDir: 'bundles' } (or hashed/) so Vite's content-hashed JS/CSS live under /bundles/*, completely separate from /assets/* (public/assets/).
Version unhashed static assets or add a vercel.json header policy:
Best option: Version the static asset root (e.g. public/assets/v1/... or append ?v=<hash> via a Vite build manifest / constants in gameConfig.js and audioManifest.js), then apply immutable caching in web/vercel.json:
json
{
  "$schema": "https://openapi.vercel.sh/vercel.json",
  "headers": [
    {
      "source": "/bundles/(.*)",
      "headers": [
        { "key": "Cache-Control", "value": "public, max-age=31536000, immutable" }
      ]
    },
    {
      "source": "/assets/(.*)\\.(glb|mp3|ogg|opus|m4a|wav)",
      "headers": [
        { "key": "Cache-Control", "value": "public, max-age=604800, stale-while-revalidate=2592000" }
      ]
    },
    {
      "source": "/assets/(.*)\\.json",
      "headers": [
        { "key": "Cache-Control", "value": "public, max-age=3600, stale-while-revalidate=86400" }
      ]
    }
  ]
}
(If /assets/models and /assets/audio are moved to a versioned path like /assets/v1/..., you can safely bump those to public, max-age=31536000, immutable as well—meaning 0 Edge Requests and 0 bytes for returning players even across code deploys!)
Add a Cache Storage / Service Worker layer (vite-plugin-pwa or minimal SW): Cache .glb and audio responses in browser CacheStorage keyed by URL/version. Even if a player's mobile HTTP cache evicts a 2.8 MB file or you deploy a small JS fix, CacheStorage survives deployments and prevents re-downloading 20 MB of unchanged 3D/audio files.
Immediate Vercel Dashboard triage: Check Vercel Dashboard → Project / Team → Usage and Firewall / Logs to verify whether Fast Data Transfer (100 GB) or Edge Requests (1M) triggered the notice, and confirm no single scraper IP or runaway crawler is hammering /assets/ or 404 paths.
P1: Eliminate Wasted Fetches & Lazy-Load On Demand
Stop eager-loading all GLBs on boot (Train.jsx):
Remove fetch(locoUrl(id), { method: 'HEAD' }) completely (wap5.glb causes a 404 on every single load). Use a static flag on LOCOMOTIVES (hasModel: true / standIn: true already exists in gameConfig.js:93) to drive pickableLocos().
Only call loadMergedModel() for models actually required by the active route + selected consist + AI/parked trains (wap7.glb + wag9.glb + icf-blue.glb + lhb-red.glb + bvzi.glb on ndls-gzb). Defer wap4.glb, wcam1.glb, bcna.glb, and btpn.glb until chosen by the player or referenced by a route—saving ~4.70 MB on every default boot.
For Station.jsx, consider loading station-building.glb only when the player approaches a small station (or when a route containing one starts), rather than eagerly for every station mount.
Slim down & lazy-load audio (audioEngine.js, audioManifest.js, public/assets/audio/):
Remove roll-ext-fast-b.mp3 from rail/sounds.json (saves 163 KB of wasted download+decode).
Delete unused files public/assets/audio/ambience/lc-bell-crossing.mp3 (220 KB) and guard-whistle.mp3 (21 KB), and move CREDITS.md, *-LICENSE.txt, and ambience/sounds.json out of public/ into docs/ (saves ~46 KB of static files in dist/).
Transcode horn-kerala.wav (393 KB) and horn-rajasthan.wav (353 KB) to Opus/M4A/MP3 (~35–50 KB each, saving ~650 KB). Re-encode large ambience/rail loops (day-birds, night-insects, station-*, rain-*) from VBR -q:a 2 (~160–190 kbps) to ~64–96 kbps mono MP3/Opus (halves remaining audio from ~8 MB to ~3.5–4 MB).
Strip QC metadata (qc, processing, notes, excerpt) from runtime rail/sounds.json (46 KB → ~2 KB), or compile the tiny file list directly into audioManifest.js (eliminates 2 JSON requests).
Lazy-load non-essential audio: fetch rain-* / thunder-* only when weather includes rain/storm; night-insects only at dusk/night; horns on demand when selected; and have PauseMenu.jsx read audioEngine.horns instead of re-fetching horns.json.
P2: Offload Heavy Binary Assets to Zero-Egress Storage (Best Long-Term Scalability)

Because Vercel Hobby limits Fast Data Transfer to 100 GB/month and Edge Requests to 1,000,000/month, hosting 21 MB of 3D models and audio directly on Vercel will always bottleneck if the game gets shared widely (e.g., Reddit, HN, YouTube, WhatsApp).

Recommended architecture:
Keep the Vite app shell (index.html, JS chunks, CSS, icons — ~560 KB gzipped) on Vercel.
Move public/assets/models/ and public/assets/audio/ (~20.8 MB) to Cloudflare R2 (10 GB free storage, $0 egress fees, custom subdomain like assets.yourdomain.com behind Cloudflare's CDN with aggressive edge + browser Cache-Control: immutable rules and CORS Access-Control-Allow-Origin for your Vercel domain).
Expose one Vite env variable (VITE_ASSET_BASE, defaulting to import.meta.env.BASE_URL for local npm run dev and GitHub Pages compatibility) in audioManifest.js, Train.jsx, and Station.jsx.
Result on Vercel Hobby:
Vercel serves only ~0.56 MB per cold visit (and ~2–3 requests with proper Cache-Control), raising Vercel Hobby's capacity from ~4,500 sessions/month to ~175,000+ cold sessions/month before hitting 100 GB.
P3: Structural Asset & Bundle Optimizations
Optimize textures & meshes inside .glb files:
Re-export station-building.glb with resized textures (512 px / 1024 px WebP instead of 1.28 MB across 3 WebPs for a 1,911-triangle wayside office).
Create lighter web LOD / decimated versions of wap7.glb (currently 2.88 MB / 131k tris), wap4.glb (149k tris), and wcam1.glb (153k tris)—already noted as P9 in PRODUCT_AUDIT.md.
Code-split the 1.82 MB JS bundle:
Dynamically import() indiaNetwork.js (71 KB) and NetworkMap.jsx only when the user opens Bharat Network, and lazy-load CabInterior, CoachInterior, DerailmentSite, and non-default route definitions (P3 in PRODUCT_AUDIT.md).
Crawler & link-preview hygiene:
Add Disallow: /assets/ to robots.txt so search/AI crawlers don't scrape raw binaries.
Align vite.config.js (base: '/' when deploying to Vercel root, or make index.html / site.webmanifest icons match) and compress og-image.jpg further (~40–60 KB WebP/progressive JPEG) since social link previewers re-fetch it frequently.
5. Verification Checklist (For When You Apply Fixes)
Deploy with vercel.json and check response headers in Chrome DevTools → Network:
Hashed JS/CSS bundles return Cache-Control: public, max-age=31536000, immutable.
Reloading the page shows (disk cache) / (ServiceWorker) with 0 network requests for cached assets (no 304 storm).
Verify 0 404 requests on boot (wap5.glb HEAD removed).
Verify cold-load Network tab on ndls-gzb before clicking Start only downloads the active route's needed models (no wap4.glb, wcam1.glb, bcna.glb, btpn.glb, or station-building.glb).
Run npm test and npm run build in web/ after changes to confirm all 147+ unit tests pass.