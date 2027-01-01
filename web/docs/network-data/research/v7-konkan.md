# V7 research: Konkan Railway (Roha – Thokur), status as of late 2026

Researched 25 Dec 2026. Every fact has a source. "Not found" means I could not find a source, not that the fact is false.
Partway through, the web-search tool hit its usage limit. Later items were fetched directly with curl (Wikipedia raw wikitext, the Wikidata API/SPARQL, confirmtkt.com schedule pages, archive.org).

## Key sources (abbreviations used below)
- **[WP-KR]** Wikipedia, "Konkan Railway zone" (wikitext fetched 25 Dec 2026): https://en.wikipedia.org/wiki/Konkan_Railway_zone (raw: https://en.wikipedia.org/w/index.php?title=Konkan_Railway_zone&action=raw)
- **[WP-RDT]** Wikipedia route-diagram template, the source of the km chainage from Roha: https://en.wikipedia.org/wiki/Template:Konkan_Railway_RDT (raw: https://en.wikipedia.org/w/index.php?title=Template:Konkan_Railway_RDT&action=raw). Secondary: its own sources section lists Google Maps, NTES and an indiarailinfo 16345 timetable, and is tagged "{{full}}" (citation incomplete).
- **[KR-SF]** Konkan Railway "Salient Features" page (last updated 27-11-2023), official: https://konkanrailway.com/salient_features
- **[KR-RV]** KRCL press note, "Completion of the Double line work between Roha & Veer section", 31 Aug 2021, official: https://konkanrailway.com/en/node/4230
- **[KR-EL]** KRCL electrification page, official: https://konkanrailway.com/en/node/5198
- **[PIB-2026]** PIB Mumbai, 27 Mar 2026 (Panvel–Roha doubling commissioned): https://www.pib.gov.in/PressReleasePage.aspx?PRID=2246192
- **[PIB-2020]** PIB Goa, 11 Nov 2020 (SWR Hospet–Vasco doubling; Madgaon–Majorda 7 km doubled): https://pib.gov.in/PressReleasePage.aspx?PRID=1672050
- **[Goan-2025]** The Goan, 8 Sep 2025, "Railways race ahead with double tracking…": https://www.thegoan.net/goa-news/railways-race-ahead-with-double-tracking-but-key-salcete-crossings-remain-without-flyovers/135824.html
- **[Hindu-2025]** The Hindu, 24 Sep 2025, feasibility study for doubling 263 km, cited in WP-KR: https://www.thehindu.com/news/cities/Mangalore/konkan-railway-to-conduct-feasibility-study-for-patch-doubling-of-thokur-byndoor-and-majorda-vaibhavwadi-road-sections/article70087788.ece (paywalled; I read it via WP-KR)
- **[FPJ-DPR]** Free Press Journal, "Centre begins DPR for Konkan Railway doubling across 263 km key stretch": https://www.freepressjournal.in/mumbai/centre-begins-dpr-for-konkan-railway-doubling-across-263-km-key-stretch (secondary; I saw only the search snippet)
- **[CR-PROJ]** Central Railway, "List of Projects Progress upto Mar 2025" (PDF): https://cr.indianrailways.gov.in/cris//uploads/files/1742449942265-List_of%20Projects_%20Progress_%20upto_Mar2025.pdf (I saw only the search snippet: "Pen – Roha (40 km) … Commissioned on 31.03.2017")
- **[WP-VR]** Wikipedia, "Vasai Road–Roha line": https://en.wikipedia.org/wiki/Vasai_Road%E2%80%93Roha_line
- **[SPA]** Shirish Patel & Associates (the design consultant), Panval Nadi Viaduct page, archived 2008: https://web.archive.org/web/20080222044727/http://spacpl.com/bridges/panval.htm
- **[WP-SHA]** Wikipedia, "Sharavati Bridge": https://en.wikipedia.org/wiki/Sharavati_Bridge
- **[CTK-xxxxx]** confirmtkt.com train schedule pages, fetched 25 Dec 2026 (secondary, commercial aggregator): https://www.confirmtkt.com/train-schedule/NNNNN
- **[WD]** Wikidata API / SPARQL (P5696 = Indian Railways station code), fetched 25 Dec 2026: https://www.wikidata.org/wiki/Q15272988 etc.

---

## 1. Track: double line vs single line, section by section

Chainage is km from Roha, from [WP-RDT]. The KR/CR boundary is 0.819 km south of Roha [WP-RDT]. KR's official route length is 738.941 km [KR-SF]. WP-KR gives 756.25 km (likely including the CR approach); WP-RDT puts the KR/SWR boundary at 741.1 km.

| Section | km from Roha | Status | Source |
|---|---|---|---|
| Roha – Veer | 0.000 – 46.885 | **Double line**: 46.8 km, work from Oct 2016, completed 30 Aug 2021. First train was 02619 LTT–Mangaluru Central on the new Down line. | [KR-RV]; WP-KR (The Hindu, 1 Sep 2021) |
| Veer – Majorda Jn | 46.885 – 434.8 | **Single line**. A feasibility study (2025) for patch-doubling Vaibhavwadi Road–Majorda (151 km) has been tendered; this is a study only, not construction. | [WP-KR] citing [Hindu-2025] |
| Majorda Jn – Madgaon Jn | 434.8 – 442.460 | **Effectively double**. The KR line and South Western Railway's Vasco–Madgaon line run side by side. PIB (Nov 2020): "About 7 km track between Madgoan- Majorda … has also been doubled". The Goan (Sep 2025): KRC "had already completed the double tracking from Margao to Majorda nearly two decades ago". | [PIB-2020], [Goan-2025] |
| Madgaon Jn – Thokur | 442.460 – 738.440 | **Single line**. A feasibility study (2025) covers patch-doubling Mookambika Road Byndoor–Thokur (112 km). | [WP-KR] citing [Hindu-2025] |

- Summary: about 55 km is doubled (Roha–Veer and Madgaon–Majorda) and about 685 km is still single [FPJ-DPR, secondary snippet]. This matches the chainage: (434.8 − 46.9) + (738.4 − 442.5) ≈ 684 km single.
- Track doubling was studied as possible on about 324 km of plains [WP-KR, citing dna 2014]. Doubling remains at the proposal / DPR / feasibility stage. KR said it was "awaiting Railway Board nod for track doubling over 350 km" (Deccan Herald, https://www.deccanherald.com/india/konkan-railway-awaiting-railway-board-nod-for-track-doubling-over-350-km-says-official-3074831; I saw only the headline).
- Rails: 52 kg 90 UTS on the Roha–Thokur "down line" and 60 kg 90 UTS on the Roha–Veer "up line" [KR-SF]. This is consistent with the only second line being Roha–Veer.
- **Crossing stations:** KR has 72 stations: 16 with more than 3 lines, 29 with 3 lines, 23 with 2 lines, and 4 halts [KR-SF]. *Inference (not stated by KR):* on a single line, a 2-line station has a loop, so up to 68 of the 72 stations can cross trains and 4 are halts with no loop. **Which 4 stations are halts: not found.**
- Signalling: multiple-aspect colour light signals [KR-SF]. Turnouts: 1 in 12 [KR-SF]. Ruling gradient: 1 in 150 (compensated) [KR-SF]. Curves: 340 on the Roha–Thokur line [KR-SF].
- Administration: KRCL is still a separate corporation. A merger into Indian Railways is proposed but stalled over the states' equity; the latest report seen is Aug 2026 (Free Press Journal: https://www.freepressjournal.in/mumbai/konkan-railway-merger-with-indian-railways-stuck-over-states-equity-demands-and-ownership-transfer; secondary snippet).

## 2. Electrification
- **Fully electrified, Roha–Thokur.** "Electrification of entire Konkan Railway route of 740 km … was completed in March 2022 at a cost of Rs 1287 crore" [KR-EL].
- Foundation stone laid Nov 2015. Inspection was done in six phases from March 2020. The last stretch, Ratnagiri–Thivim, was inspected on 24 March (2022) and authorised on 29 March 2022 [WP-KR].
- Traction voltage on KR itself: not stated in these sources. 25 kV AC is assumed, as on Central Railway mainline; this is an assumption.

## 3. Connection to Mumbai (Central Railway)
- Roha (ROHA) is a Central Railway station in the Mumbai CR division. KR starts 0.819 km south of it [WP-RDT; WD Q15272988 operator = "Mumbai CR railway division"].
- **Panvel–Roha (75 km) doubling: commissioned** [PIB-2026, 27 Mar 2026]. Pen–Roha (40 km) was "Commissioned on 31.03.2017" [CR-PROJ, snippet]. The line is double: WP-VR infobox has tracks = 2.
- **Electrified:** yes. WP-VR infobox has electrification = Yes and speed 100 km/h. Central Railway reported 100% broad-gauge electrification in 2023 (Railway Gazette, https://www.railwaygazette.com/infrastructure/central-railway-completes-100-electrification/63742.article; headline only). A railanalysis item says Panvel–Pen–Roha is electrified (https://news.railanalysis.com/?p=55576; snippet). **Exact energisation date of Pen–Roha: not found.** Wikipedia's Roha station article says "electrified 2018" (https://en.wikipedia.org/wiki/Roha_railway_station; snippet, secondary).
- Diva–Panvel was electrified in 1991-92 at 1500 V DC and converted to 25 kV AC in 2004 [WP-VR citing IRFCA https://irfca.org/docs/electrification-history.html].
- Distances (real km, from the CR portions of the schedules): CSMT–Panvel 69 km [CTK-10103, CTK-12051]; LTT–Panvel 53 km [CTK-12619]; Diva–Panvel 25 km, Panvel–Roha 75 km (Diva 0, Panvel 25, Roha 100) [CTK-50103]. So **CSMT–Roha ≈ 144 km** and the route from Kalyan is KYN → Diva → Panvel → Roha. Diva is on the CR main line between Thane and Kalyan [WP-VR].
- Stations on Panvel–Roha with km from Diva [CTK-50103]: Panvel PNVL 25, Apta APTA 41, Jite JITE 45, Pen PEN 60, Kasu KASU 74, Nagothane NGTN 87, Roha ROHA 100.

## 4. Speed
- **Maximum (operating) speed on KR: 120 km/h** [WP-KR infobox]. The Mumbai CSMT–Madgaon Vande Bharat is also listed at MPS 120 km/h (Wikipedia, https://en.wikipedia.org/wiki/Mumbai_CSMT_-_Madgaon_Vande_Bharat_Express; snippet).
- A search snippet mentions an "Increase in the Maximum Permissible Speed (MPS) to 120 km/h for trains with LHB coaches running on the Roha (ROHA) Thokur (TOK) Roha (ROHA) section, subject to permanent speed restrictions". **I could not trace its source URL, so treat it as unverified.** A Nov 2024 DeshGujarat report also says upgrades raised the Konkan stretch maximum to 120 km/h (https://new.deshgujarat.com/2024/11/16/12-southbound-trains-from-surat-to-run-at-120-kmph-cutting-travel-time-by-1-hour; secondary).
- **Monsoon:** after the 2004 Karanjadi accident, the CRS recommendations cut monsoon speed to **75 km/h** from 120 km/h [WP-KR]. A monsoon timetable runs about 15 June – 20 October each year [WP-KR citing Indian Express 2026]; dates vary by year.
- The line was designed for 160 km/h (erail.in info page, 2018, https://erail.in/info/konkan-railway/10087; secondary). This is not the permitted speed.
- Panvel–Roha (CR): 100 km/h [WP-VR infobox; Wikipedia, not official].

## 5. Station list with km from Roha
Physical chainage from [WP-RDT]. Codes from the confirmtkt schedules [CTK-50103 (Diva–Ratnagiri passenger), CTK-10101 (Ratnagiri–Madgaon), CTK-56641 (Madgaon–Mangaluru Central passenger), CTK-10103 Mandovi Express, CTK-16345 Netravati], cross-checked with [WD] where noted.

**Important caveat on schedule km:** the long-distance schedules (10103, 12051, 22229, 12619, 16345) show KR distances about **1.4 times** the real km, which is KR's inflated "chargeable" distance. Examples: Panvel→Ratnagiri is 362 km on the 10103 schedule against 75 + 203.6 = 278.6 km real; CSMT→Madgaon is 765 km against about 586 km real. *The 1.4 factor is my calculation from the data. KR's historical "distance inflation" is mentioned in WP-KR (Indian Express 1998), but I did not find an official figure.* The passenger schedules CTK-50103 and CTK-56641 show real km that match WP-RDT within 1 km. **Use the WP-RDT km for the game.**

| km (WP-RDT) | Station | Code | Notes |
|---|---|---|---|
| 0.000 | Roha | ROHA | CR (Mumbai div.); double line to Veer |
| 12.916 | Kolad | KOL | KR Ratnagiri region starts |
| 23.860 | Indapur | INP | |
| 30.300 | Mangaon | MNI | |
| 40.785 | Goregaon Road | GNO | |
| 46.885 | Veer | VEER | end of double line |
| 55.000 | Sape Wamane | SAPE | |
| 62.785 | Karanjadi | KFD | |
| 72.900 | Vinhere | VINH | |
| 80.585 | Diwankhavati | DWV | |
| 86.000 | Kalambani Budruk | KLBN | |
| 98.285 | Khed | KHED | |
| 111.690 | Anjani | ANO | |
| 127.877 | Chiplun | CHI | |
| 137.646 | Kamathe | KMAH | |
| 146.302 | Sawarda | SVX | |
| 156.414 | Aravali Road | AVRD | |
| 162.000 | Kadavai | KDVI | |
| 170.285 | Sangameshwar Road | SGR | |
| 183.962 | Ukshi | UKC | |
| 196.482 | Bhoke | BOKE | |
| 203.600 | **Ratnagiri** | RN | |
| 218.993 | Nivasar | code not found | |
| 235.280 | Adavali | ADVI | |
| 242.000 | Veravali | code not found | |
| 250.718 | Vilavade | code not found | |
| 260.000 | Saundal | code not found | |
| 267.349 | Rajapur Road | RAJP | |
| 274.000 | Kharepatan Road | code not found | |
| 283.943 | Vaibhavwadi Road | VBW | |
| 292.000 | Achirne | code not found | |
| 299.552 | Nandgaon Road | code not found | |
| 314.951 | Kankavli | KKW | |
| 332.560 | Sindhudurg | SNDD | |
| 343.037 | **Kudal** | KUDL | |
| 353.300 | Zarap | ZARP | |
| 363.880 | Sawantwadi Road | SWV | |
| 373.500 | Madure | MADR | Maharashtra/Goa border (Terekhol River) just south; Ratnagiri/Karwar region boundary |
| 385.520 | Pernem | PERN | Goa |
| 396.430 | Thivim | THVM | |
| 413.840 | Karmali | KRMI | |
| 429.800 | Verna | VEN | |
| 434.800 | Majorda Jn | code not found | SWR line from Vasco joins; double to Madgaon |
| 437.800 | Suravali | code not found | |
| 442.460 | **Madgaon Jn** | MAO | junction with SWR towards Londa |
| 458.635 | Balli | BLLI | |
| 475.240 | Canacona | CNO | |
| 485.150 | Loliem | LOL | |
| 493.221 | Asnoti | AT | Karnataka |
| 501.021 | **Karwar** | KAWR | |
| 514.636 | Harwada | HAA | |
| 529.001 | Ankola | ANKL | |
| 536.941 | Gokarna Road | GOK | |
| 548.000 | Mirjan | MRJN | |
| 556.032 | Kumta | KT | |
| 569.812 | Honnavar | HNA | |
| 587.608 | Manki | MANK | |
| 596.005 | Murdeshwar | MRDW | |
| 604.580 | Chitrapur | CTTP | |
| 610.740 | Bhatkal | BTJL | |
| 618.600 | Shiroor | SHMI | |
| 626.475 | Mookambika Road Byndoor | BYNR | |
| 632.352 | Bijoor | BIJR | |
| 646.192 | Senapura | SEN | |
| 660.000 | Kundapura | KUDA | |
| 675.572 | Barkur | BKJ | |
| 691.900 | **Udupi** | UD | |
| 701.250 | Innanje | INJ | |
| 708.320 | Padubidri | PDD | |
| 717.450 | Nandikoor | NAND | |
| 724.800 | Mulki | MULK | |
| 733.825 | Surathkal | SL | |
| 738.440 | Thokur | TOK | end of KR; KR/SR(SWR) boundary at 741.1 |
| ~755 | **Mangaluru Jn** | MAJN | Southern Railway, Palakkad div. TOK→MAJN = 17 km (TOK 296, MAJN 313, MAQ 318 from Madgaon) [CTK-56641] |
| ~760 | Mangaluru Central | MAQ | SR terminus, 5 km beyond MAJN [CTK-56641] |

Cross-checks: CTK-56641 km from Madgaon match WP-RDT exactly. Examples: Udupi 250 against 691.9 − 442.46 = 249.4; Thokur 296 against 296.0; Karwar 60 against 58.6. CTK-50103 km from Roha: Ratnagiri 203 (303 − 100) against 203.6.

Example long-distance trains that use the whole line (secondary, confirmtkt): 12619 Matsyagandha Exp, LTT 15:10 → Mangaluru Central 07:40, daily [CTK-12619]; 16345 Netravati Exp, LTT → Thiruvananthapuram via MAJN [CTK-16345]; 12133 CSMT → Mangaluru Jn [CTK-12133]. Mumbai–Goa: 10103 Mandovi (CSMT 07:10 → MAO 19:30), 12051 Jan Shatabdi (05:10 → 14:30), 22229 Vande Bharat (05:25 → 13:10; halts DR, TNA, PNVL, KHED, RN, KKW, THVM, MAO) [CTK-10103, CTK-12051, CTK-22229].

## 6. Recommended hub candidates
Coordinates and codes come from Wikidata (P5696, P625, P137). Region/division per WD operator and WP-RDT.

| Hub | Code (WD P5696) | Wikidata | km from Roha | Gap to previous hub | State | Zone / division |
|---|---|---|---|---|---|---|
| Roha | ROHA (WD also lists "ROH") | Q15272988 | 0 (CSMT +144) | Panvel 75 / CSMT 144 | Maharashtra | Central Rly, Mumbai division |
| Ratnagiri | RN | Q19983994 | 203.600 | 203.6 | Maharashtra | KR, Ratnagiri region |
| Madgaon Jn | MAO | Q12444973 | 442.460 | 238.9 | Goa | KR, Karwar region |
| Karwar | KAWR | Q24948095 | 501.021 | 58.6 (too close to MAO for a 100–250 km hub) | Karnataka | KR, Karwar region |
| Udupi | UD | Q24948101 | 691.900 | 249.4 from MAO / 190.9 from KAWR | Karnataka | KR, Karwar region |
| Mangaluru Jn | MAJN | Q16894563 | ~755 (TOK + 17) | ~63 from UD | Karnataka | Southern Rly, Palakkad division |

Other options: Kudal KUDL (Q24944719) at 343.0 km, which is 139 from RN and 99 from MAO. Bhatkal BTJL (Q25549324) at 610.7 km, which is 168 from MAO and about 144 to MAJN. Thokur TOK (Q24945212) at 738.44, the official end of KR.

**Suggested spacing:**
- **A.** ROHA (0) → RN (203.6) → MAO (442.5) → UD (691.9) → MAJN (~755). Gaps are 204 / 239 / 249 / 63; the last gap is short.
- **B.** ROHA → RN → MAO → BTJL (610.7) → MAJN (~755). Gaps are 204 / 239 / 168 / 144, which are more even.
- Karwar is a regional headquarters but sits only 59 km from Madgaon.

Regions: KR has two regional offices, Ratnagiri and Karwar [KR-SF links; WP-RDT]. Per WP-RDT, the Ratnagiri/Karwar region boundary is at the Maharashtra/Goa border (Terekhol River, between Madure and Pernem). WD operators: Ratnagiri, Kudal and Chiplun are "Ratnagiri railway division" (Q29026289). Madgaon, Thivim, Karmali, Karwar, Udupi and Thokur are "Karwar railway division" (Q24088918). Mangaluru Jn and Central are "Palakkad railway division" (Q7126631).

Coordinates [WD]: ROHA 18.4465, 73.1236; RN 17.0028, 73.3569; MAO 15.2679, 73.9707; KAWR 14.8214, 74.1831; UD 13.3363, 74.7717; TOK 12.9636, 74.8292; MAJN 12.8662, 74.8801; KUDL 16.0177, 73.6781.

## 7. Notable features (km from Roha where WP-RDT places them)

**Tunnels.** KR has 91 tunnels [KR-SF]; WP-KR says the project involved 92. Lengths are from [WP-RDT].
- **Karbude Tunnel** (no. 35), 6.506 km: between Ukshi (184.0) and Bhoke (196.5), so roughly km 188–195. KR gives "6.5 km, longest, near Ratnagiri" [KR-SF]. WP-KR text says 6.561 km, which is inconsistent.
- **Natuwadi (Nathuwadi) Tunnel** (no. 6), 4.389 km: between Vinhere (72.9) and Diwankhavati (80.6).
- **Tike Tunnel** (no. 40), 4.077 km: between Ratnagiri (203.6) and Nivasar (219.0), after the Panval River viaduct.
- **Berdewadi Tunnel** (no. 50), 4.00 km: between Adavali (235.3) and Veravali (242.0).
- Savarde (no. 17) 3.429 km, Kamathe–Sawarda. Barcem (no. 75) 3.343 km, Balli–Canacona. Karwar (no. 80) 2.950 km, just south of Karwar. Parchuri (no. 27) 2.552 km. Aravali (no. 21) 2.161 km. Chiplun (no. 16) 2.100 km. Pernem (no. 69) 1.57 km. Honnavar (nos. 87–88) 1.254 km. Old Goa (no. 70) 0.544 km at km 411.866–412.410. All from [WP-RDT].
- 6 tunnels have ballastless track [KR-SF]; which ones: not found.

**Viaducts and bridges.** KR has 2,286 bridges (190 major) [KR-SF].
- **Panval Nadi Viaduct** (Panval River, south of Ratnagiri, between km 203.6 and Tike Tunnel) [WP-RDT]: 424 m long, single broad-gauge line, PSC box girder with 9 × 40 m plus 2 × 30 m spans, tallest pier about 64 m above bed level. It was India's first incrementally launched bridge (1994) [SPA]. KR lists "64 m, Panval River/Ratnagiri" and the first incremental-launch bridge as 420 m [KR-SF]. WP-KR: highest viaduct in India until 2010.
- **Sharavathi bridge** (Honnavar, between Honnavar 569.8 and Manki 587.6): **2,065.8 m**, the longest bridge on KR [KR-SF]. Wikipedia gives 2,060 m, with 55 × 33 m plus 11 × 22 m spans, completed 1994 [WP-SHA].
- **Zuari and Mandovi bridges** (Goa; Mandovi between Thivim and Karmali, Zuari between Karmali and Verna [WP-RDT]): KR's longest steel span, **124.2 m** open-web through girder, is on these bridges [KR-SF]. **Total lengths: not found.** The AFCONS source is a dead PDF: https://web.archive.org/web/20090304113301/http://www.afconsindia.com/Mandovi.pdf (not read).
- **Kali River bridge** (between Asnoti 493.2 and Karwar 501.0 [WP-RDT]): **length not found.**
- Other rivers crossed, in order [WP-RDT]: Savitri, Jagbudi, Vashishti, Jaigad, Bav, Kajali, Muchkundi, Arjuna, Vaghotan, Devgad, Janavali, Gad, Kasal, Karli, Terekhol, Chapora, Mandovi, Zuari, Talpona, Galgibag, Kali, Gangavalli, Aghanashini, Badagani, Sharavati, Venkatapur, Byndoor, Souparnika, Chakra, Panchagangavalli, Sita, Swarna, Udyavara, Shambhavi, Nandini.
- Earthworks: maximum embankment 25 m, deepest cutting 50 m [KR-SF].

## 8. Names in other languages (Wikidata labels, fetched 25 Dec 2026)

| Code | English (WD) | Hindi (hi) | Marathi (mr) | Kannada (kn) | Konkani (gom) |
|---|---|---|---|---|---|
| ROHA | Roha railway station | रोहा रेलवे स्टेशन | रोहा रेल्वे स्थानक | not in WD | not in WD |
| RN | Ratnagiri railway station | रतनागिरि रेलवे स्टेशन | रत्नागिरी रेल्वे स्थानक | not in WD | not in WD |
| KUDL | Kudal railway station | कुडाल रेलवे स्टेशन | कुडाळ रेल्वे स्थानक | not in WD | not in WD |
| MAO | Madgaon Junction railway station | मडगांव रेलवे स्टेशन | मडगांव रेल्वे स्थानक | not in WD | not in WD |
| KAWR | Karwar railway station | कारवार रेलवे स्टेशन | not in WD | not in WD | not in WD |
| UD | Udupi railway station | उडुपि रेलवे स्टेशन | not in WD | not in WD | not in WD |
| TOK | Thokur railway station | तोकुर रेलवे स्टेशन | not in WD | not in WD | not in WD |
| MAJN | Mangaluru Junction railway station | मंगलोर जंक्शन रेलवे स्टेशन | not in WD | ಮಂಗಳೂರು ಜಂಕ್ಷನ್ ರೈಲು ನಿಲ್ದಾಣ (Tulu: ಮಂಗಳೂರು ಜಂಕ್ಷನ್) | not in WD |
| MAQ | Mangalore Central | मैंगलोर सेंट्रल रेलवे स्टेशन | not in WD | ಮಂಗಳೂರು ಸೆಂಟ್ರಲ್ ರೈಲ್ವೆ ನಿಲ್ದಾಣ | not in WD |

Other labels: Chiplun CHI (Q19805686) hi चिपलून रेलवे स्टेशन, mr चिपळूण रेल्वे स्थानक. Thivim THVM (Q24885669) hi तिविम रेलवे स्टेशन, mr थिविम रेल्वे स्थानक. Karmali KRMI (Q25573786) hi करमली रेलवे स्टेशन, mr करमळी रेलवे स्टेशन. Kankavli KKW (Q13116238) hi कणकवली रेलवे स्टेशन, mr कणकवली रेल्वे स्थानक. Bhatkal BTJL (Q25549324) hi भटकल रेलवे स्टेशन. Kumta KT (Q25573814) hi कुमटा. Honnavar HNA (Q25573813) hi होन्नावर. Kundapura KUDA (Q25573848) hi कुन्दापुरा.
- Wikidata has no Konkani (gom / gom-deva / gom-latn / kok) labels for any of these, and no Kannada labels for Karwar, Udupi or Thokur.
- Some Hindi labels look non-standard (e.g. "रतनागिरि" for Ratnagiri; Marathi uses "रत्नागिरी"). On-platform signage spelling: not checked.

## Open items / not found
- The 4 halt stations without loops (KR-SF counts them but does not name them).
- Lengths of the Zuari, Mandovi and Kali rail bridges.
- Exact energisation date of Pen–Roha.
- An official KR sectional-speed table (120 km/h is from Wikipedia and secondary press; the LHB MPS 120 notice is untraced).
- Station codes for Nivasar, Veravali, Vilavade, Saundal, Kharepatan Road, Achirne, Nandgaon Road, Majorda, Suravali.
- WD lists two codes for Roha (ROHA and ROH); ROHA is the one schedules use.
