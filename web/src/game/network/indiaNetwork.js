// Bharat Network data (docs/NETWORK_PLAN.md, phase N0) — GENERATED from the
// cited research files by a conversion script; edit with care. Sources: docs/NETWORK_SOURCES.md
// (src ids like 'gt:S3' point there).
//
// REAL (cited): hubs and their order, distances (km, from named trains' timetables),
// station codes and names, zones, line speeds, single/double line, notable bridges,
// ghats and tunnels with approximate positions (kmApprox: placed between the stations
// the source names). Hindi / regional names are Wikidata / Wikipedia labels, not checked
// against station boards. elevationAssumed: no published station height, approximate
// city height used (game assumption). lat/lon: station coordinates from Wikidata (docs/network-data/coords.json). terrain: the leg's look in the game (game choice).
// Leg station/feature km are measured from the leg's first hub.
export const NETWORK = {
 "defaultTrip": [
  "NDLS",
  "MAS"
 ],
 "hubs": {
  "NDLS": {
   "code": "NDLS",
   "name": "New Delhi",
   "short": "New Delhi",
   "hindi": "नई दिल्ली",
   "state": "Delhi",
   "zone": "Northern Railway",
   "division": "Delhi",
   "elevationM": 214.42,
   "category": "NSG1",
   "src": [
    "gt:S1",
    "gt:S8",
    "gt:S7"
   ],
   "station": {
    "platforms": 16,
    "signature": "newdelhi",
    "food": {
     "hi": "आलू चाट",
     "en": "Aloo Chaat"
    }
   },
   "lat": 28.64231,
   "lon": 77.22,
   "metro": true
  },
  "AGC": {
   "code": "AGC",
   "name": "Agra Cantt",
   "short": "Agra Cantt",
   "hindi": "आगरा छावनी",
   "state": "Uttar Pradesh",
   "zone": "North Central Railway",
   "division": "Agra",
   "elevationM": 174,
   "category": "NSG2",
   "src": [
    "gt:S1",
    "gt:S9",
    "gt:S7",
    "gt:S34"
   ],
   "station": {
    "platforms": 6
   },
   "lat": 27.15799,
   "lon": 77.99015
  },
  "VGLJ": {
   "code": "VGLJ",
   "name": "Virangana Lakshmibai Jhansi",
   "short": "Jhansi",
   "hindi": "वीरांगना लक्ष्मीबाई झांसी",
   "state": "Uttar Pradesh",
   "zone": "North Central Railway",
   "division": "Jhansi",
   "elevationM": 260,
   "category": "NSG2",
   "src": [
    "gt:S1",
    "gt:S10",
    "gt:S7",
    "gt:S35"
   ],
   "station": {
    "platforms": 8,
    "signature": "jhansi",
    "sheds": [
     "electric"
    ],
    "shedSize": "big",
    "longestPfM": 770
   },
   "lat": 25.44358,
   "lon": 78.55299
  },
  "BPL": {
   "code": "BPL",
   "name": "Bhopal Junction",
   "short": "Bhopal Jn",
   "hindi": "भोपाल जंक्शन",
   "state": "Madhya Pradesh",
   "zone": "West Central Railway",
   "division": "Bhopal",
   "elevationM": 500,
   "category": "NSG2",
   "src": [
    "gt:S1",
    "gt:S11",
    "gt:S7",
    "gt:S36"
   ],
   "station": {
    "platforms": 6
   },
   "elevationAssumed": true,
   "lat": 23.26688,
   "lon": 77.41314
  },
  "ET": {
   "code": "ET",
   "name": "Itarsi Junction",
   "short": "Itarsi Jn",
   "hindi": "इटारसी जंक्शन",
   "state": "Madhya Pradesh",
   "zone": "West Central Railway",
   "division": "Bhopal",
   "elevationM": 329.4,
   "category": "NSG3",
   "src": [
    "gt:S1",
    "gt:S12",
    "gt:S7",
    "gt:S36"
   ],
   "station": {
    "platforms": 7,
    "sheds": [
     "electric",
     "diesel"
    ],
    "shedSize": "normal"
   },
   "lat": 22.608,
   "lon": 77.767
  },
  "NGP": {
   "code": "NGP",
   "name": "Nagpur Junction",
   "short": "Nagpur Jn",
   "hindi": "नागपुर जंक्शन",
   "regional": {
    "script": "marathi",
    "text": "नागपूर जंक्शन"
   },
   "state": "Maharashtra",
   "zone": "Central Railway",
   "division": "Nagpur (CR)",
   "elevationM": 308.66,
   "category": "NSG2",
   "src": [
    "gt:S1",
    "gt:S13",
    "gt:S7",
    "gt:S37"
   ],
   "station": {
    "platforms": 8,
    "sheds": [
     "electric"
    ],
    "shedSize": "normal",
    "food": {
     "hi": "तर्री समोसा",
     "en": "Tarri Samosa"
    }
   },
   "lat": 21.1534,
   "lon": 79.0889
  },
  "BPQ": {
   "code": "BPQ",
   "name": "Balharshah Junction",
   "short": "Balharshah Jn",
   "hindi": "बल्हारशाह",
   "regional": {
    "script": "marathi",
    "text": "बल्हारशाह जंक्शन"
   },
   "state": "Maharashtra",
   "zone": "Central Railway",
   "division": "Nagpur (CR)",
   "elevationM": 188,
   "category": null,
   "src": [
    "gt:S1",
    "gt:S14",
    "gt:S7",
    "gt:S37"
   ],
   "station": {
    "platforms": 5
   },
   "lat": 19.84902,
   "lon": 79.34859
  },
  "KZJ": {
   "code": "KZJ",
   "name": "Kazipet Junction",
   "short": "Kazipet Jn",
   "hindi": "काजीपेट",
   "regional": {
    "script": "telugu",
    "text": "కాజీపేట"
   },
   "state": "Telangana",
   "zone": "South Central Railway",
   "division": "Secunderabad",
   "elevationM": 292,
   "category": "NSG3",
   "src": [
    "gt:S3",
    "gt:S15",
    "gt:S7"
   ],
   "station": {
    "platforms": 3,
    "sheds": [
     "diesel",
     "electric"
    ],
    "shedSize": "normal"
   },
   "lat": 17.97421,
   "lon": 79.51103
  },
  "BZA": {
   "code": "BZA",
   "name": "Vijayawada Junction",
   "short": "Vijayawada Jn",
   "hindi": "विजयवाड़ा जंक्शन",
   "regional": {
    "script": "telugu",
    "text": "విజయవాడ జంక్షన్"
   },
   "state": "Andhra Pradesh",
   "zone": "South Coast Railway",
   "division": "Vijayawada",
   "elevationM": 19.354,
   "category": "NSG1",
   "src": [
    "gt:S1",
    "gt:S2",
    "gt:S16",
    "gt:S7"
   ],
   "station": {
    "platforms": 10,
    "signature": "vijayawada",
    "sheds": [
     "electric",
     "diesel",
     "demu"
    ],
    "shedSize": "normal",
    "food": {
     "hi": "दाल वड़ा · इडली",
     "en": "Dal Vada · Idli"
    }
   },
   "lat": 16.51826,
   "lon": 80.61865
  },
  "GDR": {
   "code": "GDR",
   "name": "Gudur Junction",
   "short": "Gudur Jn",
   "hindi": "गुडूर जंक्शन",
   "regional": {
    "script": "telugu",
    "text": "గూడూరు జంక్షన్"
   },
   "state": "Andhra Pradesh",
   "zone": "South Coast Railway",
   "division": "Vijayawada",
   "elevationM": 20,
   "category": "NSG3",
   "src": [
    "gt:S1",
    "gt:S17",
    "gt:S6",
    "gt:S7"
   ],
   "station": {
    "platforms": 5
   },
   "elevationAssumed": true,
   "lat": 14.14823,
   "lon": 79.84512
  },
  "MAS": {
   "code": "MAS",
   "name": "Chennai Central",
   "short": "Chennai Central",
   "hindi": "चेन्नई सेंट्रल",
   "regional": {
    "script": "tamil",
    "text": "சென்னை சென்ட்ரல்"
   },
   "state": "Tamil Nadu",
   "zone": "Southern Railway",
   "division": "Chennai",
   "elevationM": 3.465,
   "category": "NSG1",
   "src": [
    "gt:S1",
    "gt:S18",
    "gt:S7"
   ],
   "station": {
    "platforms": 17,
    "signature": "chennai",
    "sheds": [
     "electric"
    ],
    "shedSize": "normal",
    "food": {
     "hi": "रवा डोसा",
     "en": "Rava Dosa"
    },
    "longestPfM": 600
   },
   "terminus": true,
   "lat": 13.08476,
   "lon": 80.27486,
   "metro": true
  },
  "CNB": {
   "code": "CNB",
   "name": "Kanpur Central",
   "short": "Kanpur Central",
   "hindi": "कानपुर सेंट्रल",
   "state": "Uttar Pradesh",
   "zone": "North Central Railway (NCR)",
   "division": "Prayagraj",
   "elevationM": 126.63,
   "category": "NSG2",
   "src": [
    "howrah:S1",
    "howrah:S22"
   ],
   "station": {
    "platforms": 10,
    "sheds": [
     "electric"
    ],
    "shedSize": "normal"
   },
   "lat": 26.45424,
   "lon": 80.35097
  },
  "PRYJ": {
   "code": "PRYJ",
   "name": "Prayagraj Junction",
   "short": "Prayagraj Jn",
   "hindi": "प्रयागराज जंक्शन",
   "state": "Uttar Pradesh",
   "zone": "North Central Railway (NCR)",
   "division": "Prayagraj",
   "elevationM": 98,
   "category": "NSG2",
   "src": [
    "howrah:S1",
    "howrah:S23"
   ],
   "station": {
    "platforms": 10,
    "sheds": [
     "workshop"
    ],
    "shedSize": "normal",
    "food": {
     "hi": "टमाटर चाट",
     "en": "Tamatar Chaat"
    }
   },
   "elevationAssumed": true,
   "lat": 25.44624,
   "lon": 81.82882
  },
  "DDU": {
   "code": "DDU",
   "name": "Pt. Deen Dayal Upadhyaya Junction",
   "short": "Pt. DDU Jn",
   "hindi": "पं॰ दीनदयाल उपाध्याय जंक्शन",
   "state": "Uttar Pradesh",
   "zone": "East Central Railway (ECR)",
   "division": "Pt. Deen Dayal Upadhyaya",
   "elevationM": 79.273,
   "category": null,
   "src": [
    "howrah:S1",
    "howrah:S24"
   ],
   "station": {
    "platforms": 8,
    "sheds": [
     "electric",
     "diesel"
    ],
    "shedSize": "big"
   },
   "lat": 25.27815,
   "lon": 83.11925
  },
  "GAYA": {
   "code": "GAYA",
   "name": "Gaya Junction",
   "short": "Gaya Jn",
   "hindi": "गया जंक्शन",
   "state": "Bihar",
   "zone": "East Central Railway (ECR)",
   "division": "Pt. Deen Dayal Upadhyaya",
   "elevationM": 117,
   "category": "NSG2",
   "src": [
    "howrah:S1",
    "howrah:S25"
   ],
   "station": {
    "platforms": 11
   },
   "lat": 24.80398,
   "lon": 84.99929
  },
  "DHN": {
   "code": "DHN",
   "name": "Dhanbad Junction",
   "short": "Dhanbad Jn",
   "hindi": "धनबाद जंक्शन",
   "state": "Jharkhand",
   "zone": "East Central Railway (ECR)",
   "division": "Dhanbad",
   "elevationM": 235,
   "category": "NSG2",
   "src": [
    "howrah:S1",
    "howrah:S26"
   ],
   "station": {
    "platforms": 9
   },
   "lat": 23.79097,
   "lon": 86.42896
  },
  "ASN": {
   "code": "ASN",
   "name": "Asansol Junction",
   "short": "Asansol Jn",
   "hindi": "आसनसोल जंक्शन",
   "regional": {
    "script": "bengali",
    "text": "আসানসোল জংশন"
   },
   "state": "West Bengal",
   "zone": "Eastern Railway (ER)",
   "division": "Asansol",
   "elevationM": 96,
   "category": "NSG2",
   "src": [
    "howrah:S1",
    "howrah:S27"
   ],
   "station": {
    "platforms": 7,
    "sheds": [
     "electric"
    ],
    "shedSize": "big"
   },
   "lat": 23.69131,
   "lon": 86.97479
  },
  "HWH": {
   "code": "HWH",
   "name": "Howrah Junction",
   "short": "Howrah Jn",
   "hindi": "हावड़ा जंक्शन",
   "regional": {
    "script": "bengali",
    "text": "হাওড়া জংশন"
   },
   "state": "West Bengal",
   "zone": "Eastern Railway (ER); SER also uses the station",
   "division": "Howrah (ER); Kharagpur (SER)",
   "elevationM": 12,
   "category": "NSG1",
   "src": [
    "howrah:S1",
    "howrah:S28"
   ],
   "station": {
    "platforms": 24,
    "signature": "howrah",
    "sheds": [
     "electric"
    ],
    "shedSize": "normal",
    "food": {
     "hi": "चिकन कटलेट",
     "en": "Chicken Cutlet"
    },
    "longestPfM": 961
   },
   "terminus": true,
   "lat": 22.58287,
   "lon": 88.34281,
   "metro": true
  },
  "KGP": {
   "code": "KGP",
   "name": "Kharagpur Junction",
   "short": "Kharagpur Jn",
   "hindi": "खड़गपुर जंक्शन",
   "regional": {
    "script": "bengali",
    "text": "খড়গপুর জংশন"
   },
   "state": "West Bengal",
   "zone": "South Eastern Railway (SER)",
   "division": "Kharagpur",
   "elevationM": 29,
   "category": "NSG2",
   "src": [
    "eastcoast:E1",
    "eastcoast:E18"
   ],
   "station": {
    "platforms": 12,
    "signature": "kharagpur",
    "sheds": [
     "diesel",
     "workshop"
    ],
    "shedSize": "normal",
    "food": {
     "hi": "आलू दम",
     "en": "Aloo Dum"
    },
    "longestPfM": 1072.5
   },
   "lat": 22.3399,
   "lon": 87.3249
  },
  "BLS": {
   "code": "BLS",
   "name": "Balasore (Baleshwar)",
   "short": "Balasore",
   "hindi": "बालेश्वर",
   "regional": {
    "script": "odia",
    "text": "ବାଲେଶ୍ୱର"
   },
   "state": "Odisha",
   "zone": "South Eastern Railway (SER)",
   "division": "Kharagpur",
   "elevationM": 16,
   "category": "NSG3",
   "src": [
    "eastcoast:E1",
    "eastcoast:E19"
   ],
   "station": {
    "platforms": 4
   },
   "lat": 21.50052,
   "lon": 86.91958
  },
  "CTC": {
   "code": "CTC",
   "name": "Cuttack Junction",
   "short": "Cuttack Jn",
   "hindi": "कटक जंक्शन",
   "regional": {
    "script": "odia",
    "text": "କଟକ"
   },
   "state": "Odisha",
   "zone": "East Coast Railway (ECoR)",
   "division": "Khurda Road",
   "elevationM": 36,
   "category": "NSG3",
   "src": [
    "eastcoast:E1",
    "eastcoast:E20"
   ],
   "station": {
    "platforms": 5
   },
   "lat": 20.46659,
   "lon": 85.90156
  },
  "BBS": {
   "code": "BBS",
   "name": "Bhubaneswar",
   "short": "Bhubaneswar",
   "hindi": "भुवनेश्वर",
   "regional": {
    "script": "odia",
    "text": "ଭୁବନେଶ୍ୱର"
   },
   "state": "Odisha",
   "zone": "East Coast Railway (ECoR)",
   "division": "Khurda Road",
   "elevationM": 33.22,
   "category": "NSG2",
   "src": [
    "eastcoast:E1",
    "eastcoast:E21"
   ],
   "station": {
    "platforms": 6
   },
   "lat": 20.26539,
   "lon": 85.8426,
   "metro": true
  },
  "VSKP": {
   "code": "VSKP",
   "name": "Visakhapatnam Junction",
   "short": "Visakhapatnam Jn",
   "hindi": "विशाखपटनम",
   "regional": {
    "script": "telugu",
    "text": "విశాఖపట్నం జంక్షన్"
   },
   "state": "Andhra Pradesh",
   "zone": "South Coast Railway (SCoR)",
   "division": "Visakhapatnam (formerly Waltair, ECoR)",
   "elevationM": 5.97,
   "category": "NSG1",
   "src": [
    "eastcoast:E1",
    "eastcoast:E22"
   ],
   "station": {
    "platforms": 8,
    "sheds": [
     "diesel",
     "electric"
    ],
    "shedSize": "big"
   },
   "lat": 17.72159,
   "lon": 83.28951
  },
  "KOTA": {
   "code": "KOTA",
   "name": "Kota Junction",
   "short": "Kota Jn",
   "hindi": "कोटा जंक्शन",
   "state": "Rajasthan",
   "zone": "West Central Railway",
   "division": "Kota",
   "elevationM": 256,
   "category": "NSG2",
   "src": [
    "mumbai:S1",
    "mumbai:S13",
    "mumbai:S_WD"
   ],
   "station": {
    "platforms": 6
   },
   "lat": 25.22355,
   "lon": 75.8805
  },
  "RTM": {
   "code": "RTM",
   "name": "Ratlam Junction",
   "short": "Ratlam Jn",
   "hindi": "रतलाम जंक्शन",
   "state": "Madhya Pradesh",
   "zone": "Western Railway",
   "division": "Ratlam",
   "elevationM": 493,
   "category": "NSG3",
   "src": [
    "mumbai:S1",
    "mumbai:S14",
    "mumbai:S_WD"
   ],
   "station": {
    "platforms": 6,
    "sheds": [
     "diesel"
    ],
    "shedSize": "normal",
    "food": {
     "hi": "पोहा जलेबी",
     "en": "Poha Jalebi"
    }
   },
   "lat": 23.34038,
   "lon": 75.05083
  },
  "BRC": {
   "code": "BRC",
   "name": "Vadodara Junction",
   "short": "Vadodara Jn",
   "hindi": "वडोदरा जंक्शन",
   "regional": {
    "script": "gujarati",
    "text": "વડોદરા"
   },
   "state": "Gujarat",
   "zone": "Western Railway",
   "division": "Vadodara",
   "elevationM": 35.348,
   "category": "NSG2",
   "src": [
    "mumbai:S1",
    "mumbai:S15",
    "mumbai:S_WD"
   ],
   "station": {
    "platforms": 6,
    "sheds": [
     "electric"
    ],
    "shedSize": "normal"
   },
   "lat": 22.31076,
   "lon": 73.18107
  },
  "ST": {
   "code": "ST",
   "name": "Surat",
   "short": "Surat",
   "hindi": "सूरत",
   "regional": {
    "script": "gujarati",
    "text": "સુરત"
   },
   "state": "Gujarat",
   "zone": "Western Railway",
   "division": "Mumbai WR",
   "elevationM": 59.22,
   "category": "NSG1",
   "src": [
    "mumbai:S1",
    "mumbai:S16",
    "mumbai:S_WD"
   ],
   "station": {
    "platforms": 4,
    "signature": "surat"
   },
   "lat": 21.20657,
   "lon": 72.84079
  },
  "MMCT": {
   "code": "MMCT",
   "name": "Mumbai Central",
   "short": "Mumbai Central",
   "hindi": "मुंबई सेंट्रल",
   "regional": {
    "script": "marathi",
    "text": "मुंबई सेंट्रल"
   },
   "state": "Maharashtra",
   "zone": "Western Railway",
   "division": "Mumbai WR",
   "elevationM": 6.62,
   "category": "NSG1",
   "src": [
    "mumbai:S1",
    "mumbai:S17",
    "mumbai:S_WD"
   ],
   "station": {
    "platforms": 9,
    "signature": "mumbaicentral",
    "food": {
     "hi": "बटाटा वड़ा",
     "en": "Batata Vada"
    }
   },
   "terminus": true,
   "lat": 18.97067,
   "lon": 72.81938,
   "metro": true
  },
  "CSMT": {
   "code": "CSMT",
   "name": "Chhatrapati Shivaji Maharaj Terminus",
   "short": "Mumbai CSMT",
   "hindi": "छत्रपति शिवाजी महाराज टर्मिनस",
   "regional": {
    "script": "marathi",
    "text": "छत्रपती शिवाजी महाराज टर्मिनस"
   },
   "state": "Maharashtra",
   "zone": "Central Railway",
   "division": "Mumbai CR",
   "elevationM": 10,
   "category": "NSG1",
   "src": [
    "southwest:S1",
    "southwest:S17",
    "southwest:S_WD"
   ],
   "station": {
    "platforms": 18,
    "signature": "csmt"
   },
   "elevationAssumed": true,
   "terminus": true,
   "lat": 18.9398,
   "lon": 72.8355,
   "metro": true
  },
  "PUNE": {
   "code": "PUNE",
   "name": "Pune Junction",
   "short": "Pune Jn",
   "hindi": "पुणे जंक्शन",
   "regional": {
    "script": "marathi",
    "text": "पुणे"
   },
   "state": "Maharashtra",
   "zone": "Central Railway",
   "division": "Pune",
   "elevationM": 560,
   "category": null,
   "src": [
    "southwest:S1",
    "southwest:S18",
    "southwest:S_WD"
   ],
   "station": {
    "platforms": 6,
    "sheds": [
     "diesel"
    ],
    "shedSize": "normal"
   },
   "lat": 18.52938,
   "lon": 73.87309
  },
  "SUR": {
   "code": "SUR",
   "name": "Solapur",
   "short": "Solapur",
   "hindi": "सोलापुर",
   "regional": {
    "script": "marathi",
    "text": "सोलापूर"
   },
   "state": "Maharashtra",
   "zone": "Central Railway",
   "division": "Solapur",
   "elevationM": 455,
   "category": "NSG2",
   "src": [
    "southwest:S1",
    "southwest:S19",
    "southwest:S_WD"
   ],
   "station": {
    "platforms": 5
   },
   "lat": 17.6645,
   "lon": 75.8934
  },
  "WADI": {
   "code": "WADI",
   "name": "Wadi Junction",
   "short": "Wadi Jn",
   "hindi": "वाडी जंक्शन",
   "regional": {
    "script": "kannada",
    "text": "ವಾಡಿ ಜಂಕ್ಷನ್"
   },
   "state": "Karnataka",
   "zone": "Central Railway",
   "division": "Solapur",
   "elevationM": 428,
   "category": null,
   "src": [
    "southwest:S1",
    "southwest:S20",
    "southwest:S_WD"
   ],
   "station": {
    "platforms": 4
   },
   "lat": 17.05431,
   "lon": 76.99155
  },
  "GTL": {
   "code": "GTL",
   "name": "Guntakal Junction",
   "short": "Guntakal Jn",
   "hindi": "गुंतकुल",
   "regional": {
    "script": "telugu",
    "text": "గుంతకల్లు జంక్షన్"
   },
   "state": "Andhra Pradesh",
   "zone": "South Coast Railway",
   "division": "Guntakal",
   "elevationM": 453,
   "category": "NSG3",
   "src": [
    "southwest:S1",
    "southwest:S21",
    "southwest:S_WD"
   ],
   "station": {
    "platforms": 7,
    "sheds": [
     "diesel",
     "electric"
    ],
    "shedSize": "normal",
    "food": {
     "hi": "वेन पोंगल",
     "en": "Ven Pongal"
    }
   },
   "lat": 15.17556,
   "lon": 77.36661
  },
  "RU": {
   "code": "RU",
   "name": "Renigunta Junction",
   "short": "Renigunta Jn",
   "hindi": "रेणिगुंटा जंक्शन",
   "regional": {
    "script": "telugu",
    "text": "రేణిగుంట జంక్షన్"
   },
   "state": "Andhra Pradesh",
   "zone": "South Coast Railway",
   "division": "Guntakal",
   "elevationM": 113,
   "category": null,
   "src": [
    "southwest:S1",
    "southwest:S22",
    "southwest:S_WD"
   ],
   "station": {
    "platforms": 5
   },
   "lat": 13.63626,
   "lon": 79.50629
  },
  "KPD": {
   "code": "KPD",
   "name": "Katpadi Junction",
   "short": "Katpadi Jn",
   "hindi": "काटपाड़ी जंक्शन",
   "regional": {
    "script": "tamil",
    "text": "காட்பாடி சந்திப்பு"
   },
   "state": "Tamil Nadu",
   "zone": "Southern Railway",
   "division": "Chennai",
   "elevationM": 213,
   "category": "NSG2",
   "src": [
    "southwest:S5",
    "southwest:S24",
    "southwest:S_WD"
   ],
   "station": {
    "platforms": 5
   },
   "lat": 12.97273,
   "lon": 79.13534
  },
  "JTJ": {
   "code": "JTJ",
   "name": "Jolarpettai Junction",
   "short": "Jolarpettai Jn",
   "hindi": "जोलारपेट्टै जंक्शन",
   "regional": {
    "script": "tamil",
    "text": "ஜோலார்பேட்டை சந்திப்பு"
   },
   "state": "Tamil Nadu",
   "zone": "Southern Railway",
   "division": "Chennai",
   "elevationM": 417,
   "category": "NSG3",
   "src": [
    "southwest:S5",
    "southwest:S25",
    "southwest:S_WD"
   ],
   "station": {
    "platforms": 5
   },
   "lat": 12.56085,
   "lon": 78.57782
  },
  "BWT": {
   "code": "BWT",
   "name": "Bangarapet Junction",
   "short": "Bangarapet Jn",
   "hindi": "बंगारपेट",
   "state": "Karnataka",
   "zone": "South Western Railway",
   "division": "Bangalore",
   "elevationM": 815,
   "category": "NSG3",
   "src": [
    "southwest:S5",
    "southwest:S26",
    "southwest:S_WD"
   ],
   "station": {
    "platforms": 6
   },
   "lat": 12.98481,
   "lon": 78.17819
  },
  "SBC": {
   "code": "SBC",
   "name": "KSR Bengaluru City Junction",
   "short": "Bengaluru",
   "hindi": "क्रांतिवीर संगोली रायण्णा",
   "regional": {
    "script": "kannada",
    "text": "ಬೆಂಗಳೂರು ನಗರ"
   },
   "state": "Karnataka",
   "zone": "South Western Railway",
   "division": "Bangalore",
   "elevationM": 920,
   "category": "NSG1",
   "src": [
    "southwest:S5",
    "southwest:S7",
    "southwest:S27",
    "southwest:S_WD"
   ],
   "station": {
    "platforms": 10,
    "sheds": [
     "mixed"
    ],
    "shedSize": "normal"
   },
   "lat": 12.9776,
   "lon": 77.56808,
   "metro": true
  },
  "KYN": {
   "code": "KYN",
   "name": "Kalyan Junction",
   "short": "Kalyan Jn",
   "hindi": "कल्याण जंक्शन",
   "regional": {
    "script": "marathi",
    "text": "कल्याण"
   },
   "state": "Maharashtra",
   "zone": "Central Railway",
   "division": "Mumbai CR",
   "elevationM": 8.84,
   "category": "NSG1",
   "src": [
    "nagpur:S1",
    "nagpur:S20",
    "nagpur:S_WD"
   ],
   "station": {
    "platforms": 8,
    "sheds": [
     "electric",
     "diesel"
    ],
    "shedSize": "normal"
   },
   "lat": 19.23472,
   "lon": 73.12974
  },
  "IGP": {
   "code": "IGP",
   "name": "Igatpuri",
   "short": "Igatpuri",
   "hindi": "इगतपुरी",
   "regional": {
    "script": "marathi",
    "text": "इगतपुरी"
   },
   "state": "Maharashtra",
   "zone": "Central Railway",
   "division": "Mumbai CR",
   "elevationM": 599.4,
   "category": null,
   "src": [
    "nagpur:S1",
    "nagpur:S21",
    "nagpur:S_WD"
   ],
   "station": {
    "platforms": 4,
    "signature": "igatpuri",
    "food": {
     "hi": "वड़ा पाव",
     "en": "Wada Pav"
    },
    "bankers": {
     "toward": "KYN"
    }
   },
   "lat": 19.69405,
   "lon": 73.56238
  },
  "MMR": {
   "code": "MMR",
   "name": "Manmad Junction",
   "short": "Manmad Jn",
   "hindi": "मनमाड जंक्शन",
   "regional": {
    "script": "marathi",
    "text": "मनमाड"
   },
   "state": "Maharashtra",
   "zone": "Central Railway",
   "division": "Bhusawal",
   "elevationM": 557.84,
   "category": null,
   "src": [
    "nagpur:S1",
    "nagpur:S22",
    "nagpur:S_WD"
   ],
   "station": {
    "platforms": 6,
    "sheds": [
     "workshop"
    ],
    "shedSize": "normal"
   },
   "lat": 20.24989,
   "lon": 74.4383
  },
  "BSL": {
   "code": "BSL",
   "name": "Bhusaval Junction",
   "short": "Bhusaval Jn",
   "hindi": "भुसावल जंक्शन",
   "regional": {
    "script": "marathi",
    "text": "भुसावळ"
   },
   "state": "Maharashtra",
   "zone": "Central Railway",
   "division": "Bhusawal",
   "elevationM": 205.03,
   "category": null,
   "src": [
    "nagpur:S1",
    "nagpur:S23",
    "nagpur:S_WD"
   ],
   "station": {
    "platforms": 9,
    "sheds": [
     "electric",
     "workshop"
    ],
    "shedSize": "normal"
   },
   "lat": 21.04728,
   "lon": 75.78867
  },
  "R": {
   "code": "R",
   "name": "Raipur Junction",
   "short": "Raipur Jn",
   "hindi": "रायपुर जंक्शन",
   "state": "Chhattisgarh",
   "zone": "South East Central Railway",
   "division": "Raipur",
   "elevationM": 314.35,
   "category": "NSG2",
   "src": [
    "nagpur:S1",
    "nagpur:S25",
    "nagpur:S_WD"
   ],
   "station": {
    "platforms": 7,
    "sheds": [
     "diesel"
    ],
    "shedSize": "normal"
   },
   "lat": 21.25646,
   "lon": 81.62933
  },
  "BSP": {
   "code": "BSP",
   "name": "Bilaspur Junction",
   "short": "Bilaspur Jn",
   "hindi": "बिलासपुर जंक्शन",
   "state": "Chhattisgarh",
   "zone": "South East Central Railway",
   "division": "Bilaspur",
   "elevationM": 292.3,
   "category": "NSG2",
   "src": [
    "nagpur:S1",
    "nagpur:S26",
    "nagpur:S_WD"
   ],
   "station": {
    "platforms": 8,
    "sheds": [
     "electric"
    ],
    "shedSize": "normal"
   },
   "lat": 22.05747,
   "lon": 82.16759
  },
  "JSG": {
   "code": "JSG",
   "name": "Jharsuguda Junction",
   "short": "Jharsuguda Jn",
   "hindi": "झारसुगुड़ा",
   "regional": {
    "script": "odia",
    "text": "ଝାରସୁଗୁଡା"
   },
   "state": "Odisha",
   "zone": "South Eastern Railway",
   "division": "Chakradharpur",
   "elevationM": 218,
   "category": null,
   "src": [
    "nagpur:S1",
    "nagpur:S27",
    "nagpur:S_WD"
   ],
   "station": {
    "platforms": 5
   },
   "lat": 21.86227,
   "lon": 84.01743
  },
  "TATA": {
   "code": "TATA",
   "name": "Tatanagar Junction",
   "short": "Tatanagar Jn",
   "hindi": "टाटानगर जंक्शन",
   "state": "Jharkhand",
   "zone": "South Eastern Railway",
   "division": "Chakradharpur",
   "elevationM": 135,
   "category": "NSG2",
   "src": [
    "nagpur:S1",
    "nagpur:S28",
    "nagpur:S_WD"
   ],
   "station": {
    "platforms": 6,
    "sheds": [
     "electric"
    ],
    "shedSize": "normal",
    "food": {
     "hi": "फिश करी चावल",
     "en": "Fish Curry Rice"
    }
   },
   "elevationAssumed": true,
   "lat": 22.76895,
   "lon": 86.20056
  },
  "GMO": {
   "code": "GMO",
   "name": "Netaji Subhas Chandra Bose Gomoh Junction",
   "short": "Gomoh",
   "hindi": "नेताजी सुभाष चंद्र बोस गोमो जंक्शन",
   "state": "Jharkhand",
   "zone": "East Central Railway (ECR)",
   "division": "Dhanbad",
   "elevationM": 239,
   "category": null,
   "src": [
    "odisha:O1",
    "odisha:O9"
   ],
   "station": {
    "platforms": 6,
    "signature": "gomoh",
    "sheds": [
     "electric"
    ],
    "shedSize": "big"
   },
   "lat": 23.87311,
   "lon": 86.14823
  },
  "ADRA": {
   "code": "ADRA",
   "name": "Adra Junction",
   "short": "Adra Jn",
   "hindi": "आद्रा जंक्शन",
   "regional": {
    "script": "bengali",
    "text": "আদ্রা জংশন"
   },
   "state": "West Bengal",
   "zone": "South Eastern Railway (SER)",
   "division": "Adra",
   "elevationM": 185,
   "category": "NSG4",
   "src": [
    "odisha:O1",
    "odisha:O10"
   ],
   "station": {
    "platforms": 4
   },
   "lat": 23.49599,
   "lon": 86.67467
  },
  "HIJ": {
   "code": "HIJ",
   "name": "Hijli (Kharagpur)",
   "short": "Hijli",
   "hindi": "हिजली",
   "regional": {
    "script": "bengali",
    "text": "হিজলি"
   },
   "state": "West Bengal",
   "zone": "South Eastern Railway (SER)",
   "division": "Kharagpur",
   "elevationM": 48,
   "category": null,
   "src": [
    "odisha:O1",
    "odisha:O11",
    "odisha:O6"
   ],
   "station": {
    "platforms": 2
   },
   "lat": 22.31992,
   "lon": 87.32017
  },
  "ROHA": {
   "code": "ROHA",
   "name": "Roha",
   "short": "Roha",
   "hindi": "रोहा",
   "regional": {
    "script": "marathi",
    "text": "रोहा"
   },
   "state": "Maharashtra",
   "zone": "Central Railway",
   "division": "Mumbai CR",
   "elevationM": 6.613,
   "category": null,
   "src": [
    "konkan:K2",
    "konkan:K10",
    "konkan:K13",
    "konkan:S_WD"
   ],
   "station": {
    "platforms": 3
   },
   "lat": 18.44649,
   "lon": 73.12358
  },
  "RN": {
   "code": "RN",
   "name": "Ratnagiri",
   "short": "Ratnagiri",
   "hindi": "रतनागिरि",
   "regional": {
    "script": "marathi",
    "text": "रत्नागिरी"
   },
   "state": "Maharashtra",
   "zone": "Konkan Railway",
   "division": "Ratnagiri",
   "elevationM": 125,
   "category": null,
   "src": [
    "konkan:K2",
    "konkan:K14",
    "konkan:S_WD"
   ],
   "station": {
    "platforms": 3
   },
   "lat": 17.00279,
   "lon": 73.35694
  },
  "MAO": {
   "code": "MAO",
   "name": "Madgaon Junction",
   "short": "Madgaon Jn",
   "hindi": "मडगांव",
   "state": "Goa",
   "zone": "Konkan Railway",
   "division": "Karwar",
   "elevationM": 8.852,
   "category": null,
   "src": [
    "konkan:K2",
    "konkan:K15",
    "konkan:S_WD"
   ],
   "station": {
    "platforms": 6
   },
   "lat": 15.26791,
   "lon": 73.97072
  },
  "BTJL": {
   "code": "BTJL",
   "name": "Bhatkal",
   "short": "Bhatkal",
   "hindi": "भटकल",
   "state": "Karnataka",
   "zone": "Konkan Railway",
   "division": "Karwar",
   "elevationM": 20,
   "category": null,
   "src": [
    "konkan:K2",
    "konkan:K17",
    "konkan:S_WD"
   ],
   "station": {
    "platforms": 2
   },
   "elevationAssumed": true,
   "lat": 13.9894,
   "lon": 74.5657
  },
  "MAJN": {
   "code": "MAJN",
   "name": "Mangaluru Junction",
   "short": "Mangaluru Jn",
   "hindi": "मंगलोर जंक्शन",
   "regional": {
    "script": "kannada",
    "text": "ಮಂಗಳೂರು ಜಂಕ್ಷನ್"
   },
   "state": "Karnataka",
   "zone": "Southern Railway",
   "division": "Palakkad",
   "elevationM": 24,
   "category": null,
   "src": [
    "konkan:K11",
    "konkan:K16",
    "konkan:S_WD"
   ],
   "station": {
    "platforms": 3
   },
   "lat": 12.86619,
   "lon": 74.88006
  }
 },
 "corridors": [
  {
   "id": "gt",
   "name": "Grand Trunk route",
   "color": "#f08c2e",
   "legs": [
    {
     "from": "NDLS",
     "to": "AGC",
     "realKm": 195,
     "maxKmh": 160,
     "double": true,
     "electrified": true,
     "terrain": "plains",
     "stations": [ { "code": "FDB", "name": "Faridabad", "hindi": "फरीदाबाद", "km": 29 }, { "code": "PWL", "name": "Palwal", "hindi": "पलवल", "km": 58 }, { "code": "KSV", "name": "Kosi Kalan", "hindi": "कोसी कलां", "km": 100 }, { "code": "MTJ", "name": "Mathura Junction", "hindi": "मथुरा जंक्शन", "km": 141 }
     ],
     "features": [],
     "src": [ "gt:S1", "gt:S4", "gt:S19", "gt:S26"
     ]
    },
    {
     "from": "AGC",
     "to": "VGLJ",
     "realKm": 215,
     "maxKmh": 130,
     "double": true,
     "electrified": true,
     "terrain": "ravines",
     "stations": [ { "code": "DHO", "name": "Dholpur Junction", "hindi": "धौलपुर जंक्शन", "km": 52 }, { "code": "MRA", "name": "Morena", "hindi": "मोरेना", "km": 80 }, { "code": "GWL", "name": "Gwalior Junction", "hindi": "ग्वालियर जंक्शन", "km": 118 }
     ],
     "features": [ { "type": "bridge", "name": "Chambal River bridge", "km": 57, "src": [ "gt:S20" ] }
     ],
     "src": [ "gt:S1", "gt:S20", "gt:S26"
     ]
    },
    {
     "from": "VGLJ",
     "to": "BPL",
     "realKm": 291,
     "maxKmh": 130,
     "double": true,
     "electrified": true,
     "terrain": "scrub",
     "stations": [ { "code": "BINA", "name": "Bina Junction", "hindi": "बीना जंक्शन", "km": 153 }, { "code": "BAQ", "name": "Ganj Basoda", "hindi": "गंज बासौदा", "km": 199 }, { "code": "BHS", "name": "Vidisha", "hindi": "विदिशा", "km": 238 }
     ],
     "features": [ { "type": "bridge", "name": "Betwa River bridge", "km": 243, "src": [ "gt:S20" ] }
     ],
     "src": [ "gt:S1", "gt:S20", "gt:S30"
     ]
    },
    {
     "from": "BPL",
     "to": "ET",
     "realKm": 92,
     "maxKmh": 130,
     "double": true,
     "electrified": true,
     "terrain": "scrub",
     "stations": [ { "code": "RKMP", "name": "Rani Kamlapati", "hindi": "रानी कमलापति", "km": 6 }, { "code": "BNI", "name": "Budhni", "hindi": "बुदनी", "km": 66 }, { "code": "NDPM", "name": "Narmadapuram", "hindi": "नर्मदापुरम", "km": 74 }
     ],
     "features": [ { "type": "ghat", "name": "Budni ghat", "fromKm": 46, "toKm": 66, "src": [ "gt:S21", "gt:S31" ] }, { "type": "tunnel", "name": "Budnighat tunnel", "km": 63, "src": [ "gt:S21" ] }, { "type": "bridge", "name": "Narmada River bridge", "km": 78, "src": [ "gt:S21" ] }
     ],
     "src": [ "gt:S1", "gt:S21", "gt:S30", "gt:S31"
     ]
    },
    {
     "from": "ET",
     "to": "NGP",
     "realKm": 297,
     "maxKmh": 130,
     "double": true,
     "electrified": true,
     "terrain": "forest",
     "stations": [ { "code": "GDYA", "name": "Ghoradongri", "hindi": "घोड़ाडोंगरी", "km": 70 }, { "code": "BZU", "name": "Betul", "hindi": "बैतूल", "km": 107 }, { "code": "AMLA", "name": "Amla Junction", "hindi": "आमला जंक्शन", "km": 130 }, { "code": "NRKR", "name": "Narkher Junction", "hindi": "नरखेड़ जंक्शन", "km": 211 }
     ],
     "features": [ { "type": "ghat", "name": "Dharakhoh-Maramjhiri ghat", "fromKm": 81, "toKm": 101, "src": [ "gt:S21" ] }, { "type": "tunnel", "name": "Dharakhoh-Maramjhiri tunnels", "km": 91, "src": [ "gt:S21" ] }, { "type": "ghat", "name": "Teegaon-Chichonda ghat", "fromKm": 165, "toKm": 185, "src": [ "gt:S21" ] }
     ],
     "src": [ "gt:S1", "gt:S21"
     ]
    },
    {
     "from": "NGP",
     "to": "BPQ",
     "realKm": 211,
     "maxKmh": 130,
     "double": true,
     "electrified": true,
     "terrain": "blacksoil",
     "stations": [ { "code": "SEGM", "name": "Sevagram Junction", "hindi": "सेवाग्राम जंक्शन", "regional": { "script": "marathi", "text": "सेवाग्राम" }, "km": 76 }, { "code": "HGT", "name": "Hinganghat", "hindi": "हिंगनघाट", "km": 113 }, { "code": "CD", "name": "Chandrapur", "hindi": "चन्द्रपुर", "km": 197 }
     ],
     "features": [ { "type": "bridge", "name": "Wardha River bridge", "km": 172, "src": [ "gt:S22" ] }
     ],
     "src": [ "gt:S1", "gt:S22"
     ]
    },
    {
     "from": "BPQ",
     "to": "KZJ",
     "realKm": 235,
     "maxKmh": 130,
     "double": true,
     "electrified": true,
     "terrain": "forest",
     "stations": [ { "code": "SKZR", "name": "Sirpur Kagaznagar", "hindi": "सिरपुर कागजनगर", "km": 70 }, { "code": "MCI", "name": "Mancherial", "hindi": "मंचिर्याल", "regional": { "script": "telugu", "text": "మంచిర్యాల" }, "km": 128 }, { "code": "RDM", "name": "Ramagundam", "hindi": "रामगुंडम", "regional": { "script": "telugu", "text": "రామగుండం" }, "km": 142 }
     ],
     "features": [ { "type": "bridge", "name": "Godavari River bridge", "km": 134, "src": [ "gt:S22" ] }
     ],
     "src": [ "gt:S3", "gt:S22", "gt:S28", "gt:S29"
     ]
    },
    {
     "from": "KZJ",
     "to": "BZA",
     "realKm": 215,
     "maxKmh": 130,
     "double": true,
     "electrified": true,
     "terrain": "plateau",
     "stations": [ { "code": "WL", "name": "Warangal", "hindi": "वारंगल", "regional": { "script": "telugu", "text": "వరంగల్" }, "km": 8 }, { "code": "DKJ", "name": "Dornakal Junction", "hindi": "डोर्नकल जंक्शन", "regional": { "script": "telugu", "text": "డోర్నకల్ జంక్షన్" }, "km": 95 }, { "code": "KMT", "name": "Khammam", "hindi": "खम्मम", "regional": { "script": "telugu", "text": "ఖమ్మం" }, "km": 115 }
     ],
     "features": [],
     "src": [ "gt:S1", "gt:S3", "gt:S23", "gt:S28", "gt:S29"
     ]
    },
    {
     "from": "BZA",
     "to": "GDR",
     "realKm": 293,
     "maxKmh": 130,
     "double": true,
     "electrified": true,
     "terrain": "delta",
     "stations": [ { "code": "TEL", "name": "Tenali Junction", "hindi": "तेनाली जंक्शन", "regional": { "script": "telugu", "text": "తెనాలి" }, "km": 31 }, { "code": "CLX", "name": "Chirala", "hindi": "चीराला", "regional": { "script": "telugu", "text": "చీరాల" }, "km": 89 }, { "code": "OGL", "name": "Ongole", "hindi": "ओंगोले", "regional": { "script": "telugu", "text": "ఒంగోలు" }, "km": 138 }, { "code": "NLR", "name": "Nellore", "hindi": "नेल्लुर", "regional": { "script": "telugu", "text": "నెల్లూరు" }, "km": 254 }
     ],
     "features": [ { "type": "bridge", "name": "Krishna River bridge", "km": 2, "src": [ "gt:S24" ] }, { "type": "bridge", "name": "Penna", "km": 250, "src": [ "gt:S24" ] }
     ],
     "src": [ "gt:S1", "gt:S24", "gt:S28", "gt:S29"
     ]
    },
    {
     "from": "GDR",
     "to": "MAS",
     "realKm": 137,
     "maxKmh": 130,
     "double": true,
     "electrified": true,
     "terrain": "coast",
     "stations": [ { "code": "NYP", "name": "Nayudupeta", "hindi": "नायुडूपेटा", "regional": { "script": "telugu", "text": "నాయుడుపేట" }, "km": 27 }, { "code": "SPE", "name": "Sullurupeta", "hindi": "सुलूरुपेटा", "regional": { "script": "telugu", "text": "సూళ్ళూరుపేట" }, "km": 54 }, { "code": "GPD", "name": "Gummidipoondi", "hindi": "गुम्मिडिपूंडी", "regional": { "script": "tamil", "text": "கும்மிடிப்பூண்டி" }, "km": 91 }
     ],
     "features": [ { "type": "bridge", "name": "Arani River bridge", "km": 96, "src": [ "gt:S25" ] }
     ],
     "src": [ "gt:S1", "gt:S5", "gt:S25", "gt:S38"
     ]
    }
   ]
  },
  {
   "id": "howrah",
   "name": "Delhi–Howrah main line (Grand Chord)",
   "color": "#3fae5a",
   "legs": [
    {
     "from": "NDLS",
     "to": "CNB",
     "realKm": 441,
     "maxKmh": 130,
     "double": true,
     "electrified": true,
     "terrain": "plains",
     "stations": [ { "code": "GZB", "name": "Ghaziabad", "hindi": "गाज़ियाबाद", "km": 26 }, { "code": "ALJN", "name": "Aligarh Junction", "hindi": "अलीगढ़ जंक्शन", "km": 132 }, { "code": "TDL", "name": "Tundla Junction", "hindi": "टूंडला जंक्शन", "km": 210 }, { "code": "ETW", "name": "Etawah", "hindi": "इटावा", "km": 301 }
     ],
     "features": [],
     "src": [ "howrah:S1", "howrah:S5", "howrah:S6", "howrah:S8", "howrah:S9", "howrah:S10", "howrah:S2"
     ]
    },
    {
     "from": "CNB",
     "to": "PRYJ",
     "realKm": 195,
     "maxKmh": 130,
     "double": true,
     "electrified": true,
     "terrain": "plains",
     "stations": [ { "code": "FTP", "name": "Fatehpur", "hindi": "फ़तेहपुर", "km": 78 }, { "code": "BRE", "name": "Bharwari", "hindi": "भरवारी", "km": 158 }
     ],
     "features": [],
     "src": [ "howrah:S1", "howrah:S5", "howrah:S7", "howrah:S11", "howrah:S12"
     ]
    },
    {
     "from": "PRYJ",
     "to": "DDU",
     "realKm": 152,
     "maxKmh": 130,
     "double": true,
     "electrified": true,
     "terrain": "plains",
     "stations": [ { "code": "BDL", "name": "Vindhyachal", "hindi": "विंध्याचल", "km": 82 }, { "code": "MZP", "name": "Mirzapur", "hindi": "मिर्ज़ापुर", "km": 89 }, { "code": "CAR", "name": "Chunar Junction", "hindi": "चुनार जंक्शन", "km": 120 }
     ],
     "features": [ { "type": "bridge", "name": "Old Naini Bridge over the Yamuna", "km": 2, "lengthM": 1006, "src": [ "howrah:S17", "howrah:S11" ] }
     ],
     "src": [ "howrah:S1", "howrah:S3", "howrah:S7", "howrah:S11", "howrah:S12"
     ]
    },
    {
     "from": "DDU",
     "to": "GAYA",
     "realKm": 203,
     "maxKmh": 130,
     "double": true,
     "electrified": true,
     "terrain": "plains",
     "stations": [ { "code": "BBU", "name": "Bhabua Road", "hindi": "भभुआ रोड", "km": 53 }, { "code": "SSM", "name": "Sasaram", "hindi": "सासाराम", "km": 100 }, { "code": "DOS", "name": "Dehri-on-Sone", "hindi": "डेहरी ऑन सोन", "km": 118 }, { "code": "AUBR", "name": "Anugrah Narayan Road", "hindi": "अनुग्रह नारायण रोड", "km": 135 }
     ],
     "features": [ { "type": "bridge", "name": "Upper Sone Bridge / Nehru Setu over the Son river", "km": 120, "lengthM": 3064, "src": [ "howrah:S13", "howrah:S15", "howrah:S29", "howrah:S4" ] }, { "type": "bridge", "name": "Karmanasa river crossing", "km": 15, "kmApprox": true, "src": [ "howrah:S13" ] }
     ],
     "src": [ "howrah:S1", "howrah:S7", "howrah:S3", "howrah:S13"
     ]
    },
    {
     "from": "GAYA",
     "to": "DHN",
     "realKm": 199,
     "maxKmh": 130,
     "double": true,
     "electrified": true,
     "terrain": "forest",
     "stations": [ { "code": "GAP", "name": "Gurpa", "hindi": "गुरपा", "km": 44 }, { "code": "KQR", "name": "Koderma Junction", "hindi": "कोडरमा जंक्शन", "km": 76 }, { "code": "PNME", "name": "Parasnath", "hindi": "पारसनाथ", "km": 152 }, { "code": "GMO", "name": "Netaji Subhas Chandra Bose Gomoh Junction", "hindi": "नेताजी सुभाष चंद्र बोस गोमो जंक्शन", "km": 170 }
     ],
     "features": [ { "type": "bridge", "name": "Falgu river crossing just east of Gaya Jn", "km": 2, "src": [ "howrah:S14" ] }, { "type": "ghat", "name": "Gurpa-Gujhandi ghat", "fromKm": 44, "toKm": 66, "grade": 80, "src": [ "howrah:S14", "howrah:S18", "howrah:S4" ] }, { "type": "tunnel", "name": "Gurpa-Gujhandi ghat tunnels", "km": 55, "kmApprox": true, "src": [ "howrah:S19", "howrah:S14" ] }, { "type": "bridge", "name": "Barakar river crossing between Parsabad and Chaube", "km": 108, "src": [ "howrah:S14", "howrah:S4" ] }
     ],
     "src": [ "howrah:S1", "howrah:S4", "howrah:S3", "howrah:S14", "howrah:S15"
     ]
    },
    {
     "from": "DHN",
     "to": "ASN",
     "realKm": 59,
     "maxKmh": 130,
     "double": true,
     "electrified": true,
     "terrain": "scrub",
     "stations": [ { "code": "BRR", "name": "Barakar", "hindi": "बराकर", "regional": { "script": "bengali", "text": "বরাকর" }, "km": 41 }
     ],
     "features": [ { "type": "bridge", "name": "Barakar river bridge between Kumardubi and Barakar", "km": 39, "src": [ "howrah:S14" ] }
     ],
     "src": [ "howrah:S1", "howrah:S3", "howrah:S14"
     ]
    },
    {
     "from": "ASN",
     "to": "HWH",
     "realKm": 200,
     "maxKmh": 130,
     "double": true,
     "electrified": true,
     "terrain": "bengal",
     "stations": [ { "code": "RNG", "name": "Raniganj", "hindi": "रानीगंज", "regional": { "script": "bengali", "text": "রানিগঞ্জ" }, "km": 18 }, { "code": "DGR", "name": "Durgapur", "hindi": "दुर्गापुर", "regional": { "script": "bengali", "text": "দুর্গাপুর" }, "km": 42 }, { "code": "PAN", "name": "Panagarh", "hindi": "पानागढ़", "regional": { "script": "bengali", "text": "পানাগড়" }, "km": 57 }, { "code": "BWN", "name": "Barddhaman Junction", "hindi": "बर्धमान जंक्शन", "regional": { "script": "bengali", "text": "বর্ধমান জংশন" }, "km": 105 }
     ],
     "features": [],
     "src": [ "howrah:S1", "howrah:S3", "howrah:S16", "howrah:S9", "howrah:S2"
     ]
    }
   ]
  },
  {
   "id": "eastcoast",
   "name": "Howrah–Chennai East Coast line",
   "color": "#3b82d6",
   "legs": [
    {
     "from": "HWH",
     "to": "KGP",
     "realKm": 116,
     "maxKmh": 130,
     "double": true,
     "electrified": true,
     "terrain": "bengal",
     "stations": [ { "code": "SRC", "name": "Santragachi Junction", "hindi": "सांतरागाछी जंक्शन", "regional": { "script": "bengali", "text": "সাঁতরাগাছি জংশন" }, "km": 8 }, { "code": "MCA", "name": "Mecheda", "hindi": "मेचेदा", "regional": { "script": "bengali", "text": "মেচেদা" }, "km": 59 }, { "code": "PKU", "name": "Panskura", "hindi": "पांसकुड़ा", "regional": { "script": "bengali", "text": "পাঁশকুড়া" }, "km": 71 }
     ],
     "features": [ { "type": "bridge", "name": "Rupnarayan bridge", "km": 54, "lengthM": 762, "src": [ "eastcoast:E6", "eastcoast:E12" ] }, { "type": "bridge", "name": "Kangsabati", "km": 74, "src": [ "eastcoast:E6" ] }
     ],
     "src": [ "eastcoast:E1", "eastcoast:E3", "eastcoast:E6", "eastcoast:E14"
     ]
    },
    {
     "from": "KGP",
     "to": "BLS",
     "realKm": 118,
     "maxKmh": 130,
     "double": true,
     "electrified": true,
     "terrain": "odisha",
     "stations": [ { "code": "BLDA", "name": "Belda", "hindi": "बेलदा", "regional": { "script": "bengali", "text": "বেলদা" }, "km": 38 }, { "code": "JER", "name": "Jaleswar", "hindi": "जलेश्वर", "regional": { "script": "odia", "text": "ଜଳେଶ୍ୱର" }, "km": 71 }, { "code": "ROP", "name": "Rupsa Junction", "hindi": "रूपसा जंक्शन", "regional": { "script": "odia", "text": "ରୂପସା ଜଙ୍କସନ" }, "km": 100 }
     ],
     "features": [ { "type": "bridge", "name": "Subarnarekha river bridge between Jaleswar and Rajghat", "km": 75, "src": [ "eastcoast:E7" ] }, { "type": "bridge", "name": "Budhabalanga river bridge between Tikirapal and Balasore", "km": 115, "src": [ "eastcoast:E7" ] }
     ],
     "src": [ "eastcoast:E1", "eastcoast:E3", "eastcoast:E7", "eastcoast:E5", "eastcoast:E16"
     ]
    },
    {
     "from": "BLS",
     "to": "CTC",
     "realKm": 178,
     "maxKmh": 130,
     "double": true,
     "electrified": true,
     "terrain": "odisha",
     "stations": [ { "code": "SORO", "name": "Soro", "hindi": "सोरो", "regional": { "script": "odia", "text": "ସୋର" }, "km": 33 }, { "code": "BHC", "name": "Bhadrak", "hindi": "भद्रक", "regional": { "script": "odia", "text": "ଭଦ୍ରକ" }, "km": 62 }, { "code": "JJKR", "name": "Jajpur Keonjhar Road", "hindi": "जाजपुर क्योंझर रोड", "regional": { "script": "odia", "text": "ଯାଜପୁର କେନ୍ଦୁଝର ରୋଡ" }, "km": 106 }, { "code": "DNM", "name": "Dhanmandal", "hindi": "धानमंडल", "regional": { "script": "odia", "text": "ଧାନମଣ୍ଡଳ" }, "km": 142 }
     ],
     "features": [ { "type": "bridge", "name": "Baitarani river bridge", "km": 94, "kmApprox": true, "src": [ "eastcoast:E7" ] }, { "type": "bridge", "name": "Brahmani river bridge between Brahmani and Jenapur stations", "km": 121, "kmApprox": true, "src": [ "eastcoast:E7" ] }, { "type": "bridge", "name": "Birupa river bridge", "km": 146, "kmApprox": true, "src": [ "eastcoast:E7" ] }, { "type": "bridge", "name": "Mahanadi rail bridges just north of Cuttack", "km": 174, "kmApprox": true, "lengthM": 2100, "src": [ "eastcoast:E7", "eastcoast:E13" ] }
     ],
     "src": [ "eastcoast:E1", "eastcoast:E3", "eastcoast:E7", "eastcoast:E5", "eastcoast:E16"
     ]
    },
    {
     "from": "CTC",
     "to": "BBS",
     "realKm": 27,
     "maxKmh": 130,
     "double": true,
     "electrified": true,
     "terrain": "odisha",
     "stations": [ { "code": "BRAG", "name": "Barang", "hindi": "बारंग", "regional": { "script": "odia", "text": "ବାରଙ୍ଗ" }, "km": 11 }
     ],
     "features": [ { "type": "bridge", "name": "Kathajodi river bridge just south of Cuttack", "km": 3, "kmApprox": true, "src": [ "eastcoast:E7" ] }, { "type": "bridge", "name": "Kuakhai river bridge", "km": 20, "kmApprox": true, "src": [ "eastcoast:E7" ] }
     ],
     "src": [ "eastcoast:E1", "eastcoast:E3", "eastcoast:E7"
     ]
    },
    {
     "from": "BBS",
     "to": "VSKP",
     "realKm": 443,
     "maxKmh": 130,
     "double": true,
     "electrified": true,
     "terrain": "coast",
     "stations": [ { "code": "KUR", "name": "Khurda Road Junction", "hindi": "खुर्दा रोड जंक्शन", "regional": { "script": "odia", "text": "ଖୋର୍ଦ୍ଧା ରୋଡ ଜଙ୍କସନ" }, "km": 19 }, { "code": "BALU", "name": "Balugaon", "hindi": "बालुगांव", "regional": { "script": "odia", "text": "ବାଲୁଗାଁ" }, "km": 90 }, { "code": "BAM", "name": "Brahmapur (Berhampur)", "hindi": "ब्रह्मपुर", "regional": { "script": "odia", "text": "ବ୍ରହ୍ମପୁର" }, "km": 166 }, { "code": "VZM", "name": "Vizianagaram Junction", "hindi": "विजयनगरम जंक्शन", "regional": { "script": "telugu", "text": "విజయనగరం జంక్షన్" }, "km": 382 }
     ],
     "features": [ { "type": "bridge", "name": "Rushikulya river crossing between Ganjam and Chatrapur Court", "km": 139, "src": [ "eastcoast:E8" ] }, { "type": "bridge", "name": "Vamsadhara river crossing between Urlam and Srikakulam Road", "km": 306, "src": [ "eastcoast:E8" ] }, { "type": "bridge", "name": "Nagavali river crossing between Dusi and Ponduru", "km": 322, "src": [ "eastcoast:E8" ] }, { "type": "bridge", "name": "Gosthani river crossing between Korukonda and Alamanda", "km": 396, "src": [ "eastcoast:E8" ] }
     ],
     "src": [ "eastcoast:E1", "eastcoast:E3", "eastcoast:E8", "eastcoast:E16"
     ]
    },
    {
     "from": "VSKP",
     "to": "BZA",
     "realKm": 350,
     "maxKmh": 130,
     "double": true,
     "electrified": true,
     "terrain": "delta",
     "stations": [ { "code": "AKP", "name": "Anakapalle", "hindi": "अनकापल्ली", "regional": { "script": "telugu", "text": "అనకాపల్లి" }, "km": 33 }, { "code": "SLO", "name": "Samalkot Junction", "hindi": "सामलकोट जंक्शन", "regional": { "script": "telugu", "text": "సామర్లకోట జంక్షన్" }, "km": 150 }, { "code": "RJY", "name": "Rajahmundry", "hindi": "राजमुंदरी", "regional": { "script": "telugu", "text": "రాజమండ్రి" }, "km": 201 }, { "code": "EE", "name": "Eluru", "hindi": "एलुरु", "regional": { "script": "telugu", "text": "ఏలూరు" }, "km": 290 }
     ],
     "features": [ { "type": "bridge", "name": "Godavari Arch Bridge", "km": 204, "lengthM": 2745, "src": [ "eastcoast:E9", "eastcoast:E11" ] }, { "type": "bridge", "name": "Godavari Bridge", "km": 204, "src": [ "eastcoast:E9", "eastcoast:E11" ] }
     ],
     "src": [ "eastcoast:E1", "eastcoast:E3", "eastcoast:E9", "eastcoast:E11"
     ]
    }
   ]
  },
  {
   "id": "mumbai",
   "name": "Delhi–Mumbai main line",
   "color": "#e0453a",
   "legs": [
    {
     "from": "NDLS",
     "to": "KOTA",
     "realKm": 465,
     "maxKmh": 130,
     "double": true,
     "electrified": true,
     "terrain": "plains",
     "stations": [ { "code": "MTJ", "name": "Mathura Junction", "hindi": "मथुरा जंक्शन", "km": 141 }, { "code": "BTE", "name": "Bharatpur Junction", "hindi": "भरतपुर जंक्शन", "km": 174 }, { "code": "GGC", "name": "Gangapur City", "hindi": "गंगापुर सिटी", "km": 294 }, { "code": "SWM", "name": "Sawai Madhopur Junction", "hindi": "सवाई माधोपुर", "km": 357 }
     ],
     "features": [],
     "src": [ "mumbai:S1", "mumbai:S2", "mumbai:S4", "mumbai:S6", "mumbai:S7", "mumbai:S9"
     ]
    },
    {
     "from": "KOTA",
     "to": "RTM",
     "realKm": 266,
     "maxKmh": 130,
     "double": true,
     "electrified": true,
     "terrain": "scrub",
     "stations": [ { "code": "RMA", "name": "Ramganj Mandi", "hindi": "रामगंज मंडी", "km": 72 }, { "code": "BWM", "name": "Bhawani Mandi", "hindi": "भवानी मंडी", "km": 100 }, { "code": "SGZ", "name": "Shamgarh", "hindi": "शामगढ़", "km": 133 }, { "code": "NAD", "name": "Nagda Junction", "hindi": "नागदा जंक्शन", "km": 225 }
     ],
     "features": [],
     "src": [ "mumbai:S1", "mumbai:S2", "mumbai:S4", "mumbai:S6", "mumbai:S7", "mumbai:S9"
     ]
    },
    {
     "from": "RTM",
     "to": "BRC",
     "realKm": 262,
     "maxKmh": 130,
     "double": true,
     "electrified": true,
     "terrain": "scrub",
     "stations": [ { "code": "MGN", "name": "Meghnagar", "hindi": "मेघनगर", "km": 81 }, { "code": "DHD", "name": "Dahod", "hindi": "दाहोड़", "km": 114 }, { "code": "GDA", "name": "Godhra Junction", "hindi": "गोधरा जंक्शन", "km": 188 }
     ],
     "features": [],
     "src": [ "mumbai:S1", "mumbai:S2", "mumbai:S4", "mumbai:S6", "mumbai:S7", "mumbai:S9"
     ]
    },
    {
     "from": "BRC",
     "to": "ST",
     "realKm": 129,
     "maxKmh": 130,
     "double": true,
     "electrified": true,
     "terrain": "plains",
     "stations": [ { "code": "MYG", "name": "Miyagam Karjan Junction", "hindi": "मियागम करजन जंक्शन", "km": 30 }, { "code": "BH", "name": "Bharuch Junction", "hindi": "भरुच जंक्शन", "regional": { "script": "gujarati", "text": "ભરુચ જંકશન" }, "km": 70 }, { "code": "AKV", "name": "Ankleshwar Junction", "hindi": "अंकलेश्वर", "km": 79 }, { "code": "KSB", "name": "Kosamba Junction", "hindi": "कोसंबा जंक्शन", "regional": { "script": "gujarati", "text": "કોસંબા જંકશન" }, "km": 98 }
     ],
     "features": [ { "type": "bridge", "name": "Silver Jubilee Railway Bridge", "km": 74.5, "kmApprox": true, "lengthM": 1407, "src": [ "mumbai:S10" ] }, { "type": "bridge", "name": "Railway bridge No. 452 over the Tapi near Utran", "km": 122, "kmApprox": true, "lengthM": 572, "src": [ "mumbai:S11", "mumbai:S3" ] }
     ],
     "src": [ "mumbai:S1", "mumbai:S3", "mumbai:S8", "mumbai:S9", "mumbai:S10", "mumbai:S11"
     ]
    },
    {
     "from": "ST",
     "to": "MMCT",
     "realKm": 262,
     "maxKmh": 130,
     "double": true,
     "electrified": true,
     "terrain": "coast",
     "stations": [ { "code": "BL", "name": "Valsad", "hindi": "वलसाड", "km": 68 }, { "code": "VAPI", "name": "Vapi", "hindi": "वापी", "regional": { "script": "gujarati", "text": "વાપી" }, "km": 93 }, { "code": "PLG", "name": "Palghar", "hindi": "पालघर", "regional": { "script": "marathi", "text": "पालघर" }, "km": 176 }, { "code": "BVI", "name": "Borivali", "hindi": "बोरिवली", "regional": { "script": "marathi", "text": "बोरीवली" }, "km": 233 }
     ],
     "features": [],
     "src": [ "mumbai:S1", "mumbai:S3", "mumbai:S5", "mumbai:S8", "mumbai:S9"
     ]
    }
   ]
  },
  {
   "id": "southwest",
   "name": "Mumbai–Chennai line and Chennai–Bengaluru",
   "color": "#9b5de5",
   "legs": [
    {
     "from": "CSMT",
     "to": "PUNE",
     "realKm": 192,
     "maxKmh": 130,
     "double": true,
     "electrified": true,
     "terrain": "forest",
     "stations": [ { "code": "TNA", "name": "Thane", "hindi": "ठाणे", "regional": { "script": "marathi", "text": "ठाणे" }, "km": 34 }, { "code": "KYN", "name": "Kalyan Junction", "hindi": "कल्याण जंक्शन", "regional": { "script": "marathi", "text": "कल्याण" }, "km": 54 }, { "code": "KJT", "name": "Karjat", "hindi": "करजत", "regional": { "script": "marathi", "text": "कर्जत" }, "km": 100 }, { "code": "LNL", "name": "Lonavala", "hindi": "लोनावला", "regional": { "script": "marathi", "text": "लोणावळा" }, "km": 128 }
     ],
     "features": [ { "type": "ghat", "name": "Bhor Ghat incline", "kmApprox": true, "fromKm": 100, "toKm": 121, "grade": 37, "src": [ "southwest:S8", "southwest:S9", "southwest:S10", "southwest:S28" ] }
     ],
     "src": [ "southwest:S1", "southwest:S2", "southwest:S8", "southwest:S9", "southwest:S10", "southwest:S28"
     ]
    },
    {
     "from": "PUNE",
     "to": "SUR",
     "realKm": 263,
     "maxKmh": 130,
     "double": true,
     "electrified": true,
     "terrain": "scrub",
     "stations": [ { "code": "DD", "name": "Daund Junction", "hindi": "दौण्ड जंक्शन", "regional": { "script": "marathi", "text": "दौंड" }, "km": 75 }, { "code": "BGVN", "name": "Bhigwan", "hindi": "भिगवन", "regional": { "script": "marathi", "text": "भिगवण" }, "km": 103 }, { "code": "KWV", "name": "Kurduvadi Junction", "hindi": "कुर्डुवाडी जंक्शन", "regional": { "script": "marathi", "text": "कुर्डुवाडी" }, "km": 184 }
     ],
     "features": [ { "type": "bridge", "name": "Bhima river bridge on the Bhigwan–Pophlaj", "km": 143.5, "kmApprox": true, "src": [ "southwest:S16" ] }
     ],
     "src": [ "southwest:S1", "southwest:S4", "southwest:S8", "southwest:S9", "southwest:S11"
     ]
    },
    {
     "from": "SUR",
     "to": "WADI",
     "realKm": 150,
     "maxKmh": 130,
     "double": true,
     "electrified": true,
     "terrain": "scrub",
     "stations": [ { "code": "GUR", "name": "Ganagapur Road", "hindi": "गंगापुर रोड़", "km": 87 }, { "code": "KLBG", "name": "Kalaburagi Junction", "hindi": "Kalaburagi Junction", "km": 113 }, { "code": "SDB", "name": "Shahabad", "hindi": "Shahabad", "regional": { "script": "kannada", "text": "ಶಹಬಾದ್" }, "km": 140 }
     ],
     "features": [],
     "src": [ "southwest:S1", "southwest:S3", "southwest:S8", "southwest:S11"
     ]
    },
    {
     "from": "WADI",
     "to": "GTL",
     "realKm": 228,
     "maxKmh": 130,
     "double": true,
     "electrified": true,
     "terrain": "plateau",
     "stations": [ { "code": "YG", "name": "Yadgir", "hindi": "Yadgir", "regional": { "script": "kannada", "text": "ಯಾದಗಿರಿ" }, "km": 39 }, { "code": "KSN", "name": "Krishna", "hindi": "कृष्णा", "km": 82 }, { "code": "RC", "name": "Raichur", "hindi": "रायचूर", "km": 107 }, { "code": "AD", "name": "Adoni", "hindi": "आदोनी", "regional": { "script": "telugu", "text": "ఆదోని" }, "km": 176 }
     ],
     "features": [ { "type": "bridge", "name": "Kistna", "km": 94.5, "kmApprox": true, "lengthM": 1175, "src": [ "southwest:S14" ] }, { "type": "bridge", "name": "Tungabhadra crossing", "km": 141.5, "kmApprox": true, "src": [ "southwest:S15" ] }
     ],
     "src": [ "southwest:S1", "southwest:S8", "southwest:S11", "southwest:S14", "southwest:S15"
     ]
    },
    {
     "from": "GTL",
     "to": "RU",
     "realKm": 310,
     "maxKmh": 130,
     "double": true,
     "electrified": true,
     "terrain": "plateau",
     "stations": [ { "code": "GY", "name": "Gooty Junction", "hindi": "गुति जंक्शन", "km": 29 }, { "code": "YA", "name": "Yerraguntla Junction", "hindi": "यर्रागुंटला जंक्शन", "regional": { "script": "telugu", "text": "యర్రగుంట్ల జంక్షన్" }, "km": 146 }, { "code": "HX", "name": "Kadapa", "hindi": "कडपा जंक्शन", "km": 185 }, { "code": "RJP", "name": "Razampeta", "hindi": "राजमपेटा", "km": 236 }
     ],
     "features": [],
     "src": [ "southwest:S1", "southwest:S12"
     ]
    },
    {
     "from": "RU",
     "to": "MAS",
     "realKm": 141,
     "maxKmh": 130,
     "double": true,
     "electrified": true,
     "terrain": "coast",
     "stations": [ { "code": "PUT", "name": "Puttur", "hindi": "पुत्तुर", "regional": { "script": "telugu", "text": "పుత్తూరు" }, "km": 26 }, { "code": "TRT", "name": "Tiruttani", "hindi": "तिरूतणि", "regional": { "script": "tamil", "text": "திருத்தணி" }, "km": 58 }, { "code": "AJJ", "name": "Arakkonam Junction", "hindi": "अरक्कोणम जंक्शन", "regional": { "script": "tamil", "text": "அரக்கோணம்" }, "km": 72 }, { "code": "TRL", "name": "Tiruvallur", "hindi": "तिरूवल्लुर", "regional": { "script": "tamil", "text": "திருவள்ளூர்" }, "km": 99 }
     ],
     "features": [],
     "src": [ "southwest:S1", "southwest:S8"
     ]
    },
    {
     "from": "MAS",
     "to": "KPD",
     "realKm": 130,
     "maxKmh": 130,
     "double": true,
     "electrified": true,
     "terrain": "coast",
     "stations": [ { "code": "TRL", "name": "Tiruvallur", "hindi": "तिरूवल्लुर", "regional": { "script": "tamil", "text": "திருவள்ளூர்" }, "km": 42 }, { "code": "AJJ", "name": "Arakkonam Junction", "hindi": "अरक्कोणम जंक्शन", "regional": { "script": "tamil", "text": "அரக்கோணம்" }, "km": 69 }, { "code": "SHU", "name": "Sholinghur", "hindi": "शोलिंगुर", "km": 90 }, { "code": "WJR", "name": "Walajah Road Junction", "hindi": "वालाजाह रोड़ जंक्शन", "km": 105 }
     ],
     "features": [],
     "src": [ "southwest:S5", "southwest:S6", "southwest:S7", "southwest:S13"
     ]
    },
    {
     "from": "KPD",
     "to": "JTJ",
     "realKm": 84,
     "maxKmh": 130,
     "double": true,
     "electrified": true,
     "terrain": "plateau",
     "stations": [ { "code": "AB", "name": "Ambur", "hindi": "आम्बुर", "regional": { "script": "tamil", "text": "ஆம்பூர்" }, "km": 52 }, { "code": "VN", "name": "Vaniyambadi", "hindi": "वाणियंबाडि", "regional": { "script": "tamil", "text": "வாணியம்பாடி" }, "km": 68 }
     ],
     "features": [],
     "src": [ "southwest:S5", "southwest:S13", "southwest:S24", "southwest:S25"
     ]
    },
    {
     "from": "JTJ",
     "to": "BWT",
     "realKm": 78,
     "maxKmh": 130,
     "double": true,
     "electrified": true,
     "terrain": "plateau",
     "stations": [ { "code": "KPN", "name": "Kuppam", "hindi": "कुप्पम", "regional": { "script": "telugu", "text": "కుప్పం" }, "km": 43 }
     ],
     "features": [],
     "src": [ "southwest:S5", "southwest:S6", "southwest:S13", "southwest:S25", "southwest:S26"
     ]
    },
    {
     "from": "BWT",
     "to": "SBC",
     "realKm": 70,
     "maxKmh": 130,
     "double": true,
     "electrified": true,
     "terrain": "plateau",
     "stations": [ { "code": "WFD", "name": "Whitefield", "hindi": "वाईटफिल्ड", "km": 46 }, { "code": "KJM", "name": "Krishnarajapuram", "hindi": "कृष्णराजपुरम", "regional": { "script": "kannada", "text": "ಕೃಷ್ಣರಾಜಪುರಂ" }, "km": 56 }, { "code": "BNC", "name": "Bengaluru Cantonment", "hindi": "बेंगलुरु छावनी", "km": 66 }
     ],
     "features": [],
     "src": [ "southwest:S5", "southwest:S6", "southwest:S13", "southwest:S26", "southwest:S27"
     ]
    }
   ]
  },
  {
   "id": "nagpur",
   "name": "Mumbai–Howrah line via Nagpur",
   "color": "#22b8b0",
   "legs": [
    {
     "from": "CSMT",
     "to": "KYN",
     "realKm": 54,
     "maxKmh": 110,
     "double": true,
     "electrified": true,
     "terrain": "coast",
     "stations": [ { "code": "DR", "name": "Dadar", "hindi": "दादर", "regional": { "script": "marathi", "text": "दादर" }, "km": 9 }, { "code": "TNA", "name": "Thane", "hindi": "ठाणे", "regional": { "script": "marathi", "text": "ठाणे" }, "km": 34 }
     ],
     "features": [],
     "src": [ "nagpur:S1", "nagpur:S8"
     ]
    },
    {
     "from": "KYN",
     "to": "IGP",
     "realKm": 83,
     "maxKmh": 130,
     "double": true,
     "electrified": true,
     "terrain": "forest",
     "stations": [ { "code": "KSRA", "name": "Kasara", "hindi": "कसारा", "regional": { "script": "marathi", "text": "कसारा" }, "km": 67 }
     ],
     "features": [ { "type": "bridge", "name": "Ulhas River bridge", "km": 33.5, "kmApprox": true, "src": [ "nagpur:S11" ] }, { "type": "bridge", "name": "Kalu River bridge", "km": 33.5, "kmApprox": true, "src": [ "nagpur:S11" ] }, { "type": "bridge", "name": "Bhatsa River bridge", "km": 33.5, "kmApprox": true, "src": [ "nagpur:S11" ] }, { "type": "ghat", "name": "Thal Ghat / Thul Ghat / Kasara Ghat", "kmApprox": true, "fromKm": 67, "toKm": 82.3, "grade": 37, "src": [ "nagpur:S9", "nagpur:S10", "nagpur:S31", "nagpur:S21" ] }
     ],
     "src": [ "nagpur:S1", "nagpur:S9", "nagpur:S10", "nagpur:S11"
     ]
    },
    {
     "from": "IGP",
     "to": "MMR",
     "realKm": 124,
     "maxKmh": 130,
     "double": true,
     "electrified": true,
     "terrain": "scrub",
     "stations": [ { "code": "DVL", "name": "Devlali", "hindi": "देवलाली", "km": 45 }, { "code": "NK", "name": "Nasik Road", "hindi": "नासिक रोड", "regional": { "script": "marathi", "text": "नाशिक रोड" }, "km": 51 }, { "code": "NR", "name": "Niphad", "hindi": "निफाड", "km": 82 }, { "code": "LS", "name": "Lasalgaon", "hindi": "लासलगांव", "km": 99 }
     ],
     "features": [],
     "src": [ "nagpur:S1", "nagpur:S3", "nagpur:S9"
     ]
    },
    {
     "from": "MMR",
     "to": "BSL",
     "realKm": 184,
     "maxKmh": 130,
     "double": true,
     "electrified": true,
     "terrain": "blacksoil",
     "stations": [ { "code": "CSN", "name": "Chalisgaon Junction", "hindi": "चालीसगांव जंक्शन", "regional": { "script": "marathi", "text": "चाळीसगाव जंक्शन" }, "km": 67 }, { "code": "PC", "name": "Pachora Junction", "hindi": "पाचोरा जंक्शन", "km": 112 }, { "code": "JL", "name": "Jalgaon Junction", "hindi": "जलगांव", "regional": { "script": "marathi", "text": "जळगाव" }, "km": 159 }
     ],
     "features": [],
     "src": [ "nagpur:S1", "nagpur:S4", "nagpur:S9"
     ]
    },
    {
     "from": "BSL",
     "to": "NGP",
     "realKm": 392,
     "maxKmh": 130,
     "double": true,
     "electrified": true,
     "terrain": "blacksoil",
     "stations": [ { "code": "MKU", "name": "Malkapur", "hindi": "मलकापुर", "km": 50 }, { "code": "AK", "name": "Akola Junction", "hindi": "अकोला जंक्शन", "regional": { "script": "marathi", "text": "अकोला" }, "km": 139 }, { "code": "BD", "name": "Badnera Junction", "hindi": "बडनेरा जंक्शन", "regional": { "script": "marathi", "text": "बडनेरा जंक्शन" }, "km": 218 }, { "code": "WR", "name": "Wardha Junction", "hindi": "वर्धा जंक्शन", "regional": { "script": "marathi", "text": "वर्धा" }, "km": 313 }
     ],
     "features": [],
     "src": [ "nagpur:S1", "nagpur:S12"
     ]
    },
    {
     "from": "NGP",
     "to": "R",
     "realKm": 302,
     "maxKmh": 130,
     "double": true,
     "electrified": true,
     "terrain": "plains",
     "stations": [ { "code": "BRD", "name": "Bhandara Road", "hindi": "भंडारा रोड", "regional": { "script": "marathi", "text": "भंडारा रोड" }, "km": 62 }, { "code": "G", "name": "Gondia Junction", "hindi": "गोंडिया", "regional": { "script": "marathi", "text": "गोंदिया" }, "km": 130 }, { "code": "DGG", "name": "Dongargarh", "hindi": "दोनगारगढ़", "km": 203 }, { "code": "DURG", "name": "Durg Junction", "hindi": "दुर्ग जंक्शन", "km": 265 }
     ],
     "features": [],
     "src": [ "nagpur:S1", "nagpur:S13", "nagpur:S19"
     ]
    },
    {
     "from": "R",
     "to": "BSP",
     "realKm": 111,
     "maxKmh": 130,
     "double": true,
     "electrified": true,
     "terrain": "plains",
     "stations": [ { "code": "TLD", "name": "Tilda Neora", "hindi": "तिलदा", "km": 38 }, { "code": "BYT", "name": "Bhatapara", "hindi": "भाटापारा", "km": 64 }
     ],
     "features": [],
     "src": [ "nagpur:S1", "nagpur:S5", "nagpur:S13"
     ]
    },
    {
     "from": "BSP",
     "to": "JSG",
     "realKm": 204,
     "maxKmh": 130,
     "double": true,
     "electrified": true,
     "terrain": "forest",
     "stations": [ { "code": "CPH", "name": "Champa Junction", "hindi": "चम्पा जंक्शन", "km": 53 }, { "code": "KHS", "name": "Kharsia", "hindi": "खारसिया", "km": 98 }, { "code": "RIG", "name": "Raigarh", "hindi": "रायगढ़", "km": 132 }, { "code": "BRJN", "name": "Brajrajnagar", "hindi": "ब्रजराज नगर", "regional": { "script": "odia", "text": "ବ୍ରଜରାଜନଗର" }, "km": 192 }
     ],
     "features": [],
     "src": [ "nagpur:S1", "nagpur:S14", "nagpur:S18"
     ]
    },
    {
     "from": "JSG",
     "to": "TATA",
     "realKm": 265,
     "maxKmh": 130,
     "double": true,
     "electrified": true,
     "terrain": "forest",
     "stations": [ { "code": "BMB", "name": "Bamra", "hindi": "बामरा", "regional": { "script": "odia", "text": "ବାମରା" }, "km": 37 }, { "code": "GP", "name": "Raj Gangpur", "hindi": "राज गंगपुर", "regional": { "script": "odia", "text": "ରାଜଗାଙ୍ଗପୁର" }, "km": 72 }, { "code": "ROU", "name": "Rourkela Junction", "hindi": "राउरकेला", "regional": { "script": "odia", "text": "ରାଉରକେଲା ଜଙ୍କସନ" }, "km": 101 }, { "code": "CKP", "name": "Chakradharpur", "hindi": "चक्रधरपुर", "km": 202 }
     ],
     "features": [ { "type": "tunnel", "name": "Saranda tunnels", "km": 151.5, "kmApprox": true, "src": [ "nagpur:S14", "nagpur:S15" ] }
     ],
     "src": [ "nagpur:S1", "nagpur:S5", "nagpur:S14", "nagpur:S15", "nagpur:S18"
     ]
    },
    {
     "from": "TATA",
     "to": "KGP",
     "realKm": 134,
     "maxKmh": 130,
     "double": true,
     "electrified": true,
     "terrain": "bengal",
     "stations": [ { "code": "RHE", "name": "Rakha Mines", "hindi": "राखा माइन्स", "km": 20 }, { "code": "GTS", "name": "Ghatsila", "hindi": "घाटशिला", "km": 37 }, { "code": "CKU", "name": "Chakulia", "hindi": "चाकुलिया", "km": 67 }, { "code": "JGM", "name": "Jhargram", "hindi": "झाडग्राम", "regional": { "script": "bengali", "text": "ঝাড়গ্রাম" }, "km": 96 }
     ],
     "features": [],
     "src": [ "nagpur:S1", "nagpur:S6", "nagpur:S7", "nagpur:S16", "nagpur:S18"
     ]
    }
   ]
  },
  {
   "id": "odisha",
   "name": "Delhi–Bhubaneswar Rajdhani route",
   "color": "#e8b923",
   "legs": [
    {
     "from": "GAYA",
     "to": "GMO",
     "realKm": 170,
     "maxKmh": 130,
     "double": true,
     "electrified": true,
     "terrain": "forest",
     "stations": [ { "code": "GAP", "name": "Gurpa", "hindi": "गुरपा", "km": 44 }, { "code": "GJD", "name": "Gujhandi", "hindi": "गझंडी", "km": 66 }, { "code": "KQR", "name": "Koderma Junction", "hindi": "कोडरमा जंक्शन", "km": 76 }, { "code": "PNME", "name": "Parasnath", "hindi": "पारसनाथ", "km": 152 }
     ],
     "features": [ { "type": "ghat", "name": "Gurpa-Gujhandi ghat", "fromKm": 44, "toKm": 66, "grade": 80, "src": [ "odisha:O15", "odisha:O13" ] }, { "type": "tunnel", "name": "Gurpa-Gujhandi ghat tunnels", "km": 55, "kmApprox": true, "src": [ "odisha:O15" ] }
     ],
     "src": [ "odisha:O1", "odisha:O13", "odisha:O15"
     ]
    },
    {
     "from": "GMO",
     "to": "ADRA",
     "realKm": 73,
     "maxKmh": null,
     "double": true,
     "electrified": true,
     "terrain": "scrub",
     "stations": [],
     "features": [ { "type": "bridge", "name": "Damodar river crossing", "km": 36, "kmApprox": true, "src": [ "odisha:O8" ] }
     ],
     "src": [ "odisha:O1", "odisha:O5", "odisha:O8"
     ]
    },
    {
     "from": "ADRA",
     "to": "HIJ",
     "realKm": 174,
     "maxKmh": 110,
     "double": true,
     "electrified": true,
     "terrain": "bengal",
     "stations": [ { "code": "BQA", "name": "Bankura Junction", "hindi": "बांकुड़ा जंक्शन", "regional": { "script": "bengali", "text": "বাঁকুড়া জংশন" }, "km": 53 }, { "code": "VSU", "name": "Bishnupur", "hindi": "बिष्णुपुर", "regional": { "script": "bengali", "text": "বিষ্ণুপুর" }, "km": 83 }, { "code": "GBA", "name": "Garbeta", "hindi": "गड़बेता", "regional": { "script": "bengali", "text": "গড়বেতা" }, "km": 108 }, { "code": "MDN", "name": "Midnapore (Medinipur)", "hindi": "मेदिनीपुर", "regional": { "script": "bengali", "text": "মেদিনীপুর" }, "km": 155 }
     ],
     "features": [ { "type": "bridge", "name": "Dwarakeswar river crossing between Supur and Bheduasol", "km": 66, "kmApprox": true, "src": [ "odisha:O7" ] }, { "type": "bridge", "name": "Shilabati river crossing between Bogri Road and Garbeta", "km": 101, "kmApprox": true, "src": [ "odisha:O7" ] }, { "type": "bridge", "name": "Kangsabati river crossing between Midnapore and Cossye Halt", "km": 158, "kmApprox": true, "src": [ "odisha:O7" ] }
     ],
     "src": [ "odisha:O1", "odisha:O4", "odisha:O5", "odisha:O7", "odisha:O6"
     ]
    },
    {
     "from": "HIJ",
     "to": "BLS",
     "realKm": 112,
     "maxKmh": 130,
     "double": true,
     "electrified": true,
     "terrain": "odisha",
     "stations": [ { "code": "JER", "name": "Jaleswar", "hindi": "जलेश्वर", "regional": { "script": "odia", "text": "ଜଳେଶ୍ୱର" }, "km": 65 }
     ],
     "features": [ { "type": "bridge", "name": "Subarnarekha river bridge between Jaleswar and Rajghat", "km": 69, "src": [ "odisha:O14" ] }, { "type": "bridge", "name": "Budhabalanga river bridge between Tikirapal and Balasore", "km": 109, "src": [ "odisha:O14" ] }
     ],
     "src": [ "odisha:O1", "odisha:O12", "odisha:O14"
     ]
    }
   ]
  },
  {
   "id": "konkan",
   "name": "Konkan Railway",
   "color": "#d94f9a",
   "legs": [
    {
     "from": "CSMT",
     "to": "ROHA",
     "realKm": 144,
     "maxKmh": 100,
     "double": true,
     "electrified": true,
     "terrain": "coast",
     "stations": [ { "code": "PNVL", "name": "Panvel", "hindi": "पन्वेल", "regional": { "script": "marathi", "text": "पनवेल" }, "km": 69 }, { "code": "PEN", "name": "Pen", "hindi": "पेन", "regional": { "script": "marathi", "text": "पेण" }, "km": 104 }, { "code": "NGTN", "name": "Nagothane", "hindi": "नागोठने", "regional": { "script": "marathi", "text": "नागोठणे" }, "km": 131 }
     ],
     "features": [],
     "src": [ "konkan:K6", "konkan:K8", "konkan:K9", "konkan:K10"
     ]
    },
    {
     "from": "ROHA",
     "to": "RN",
     "realKm": 203.6,
     "maxKmh": 120,
     "double": false,
     "electrified": true,
     "terrain": "forest",
     "stations": [ { "code": "VEER", "name": "Veer", "hindi": "वीर", "regional": { "script": "marathi", "text": "वीर" }, "km": 46.9 }, { "code": "KHED", "name": "Khed", "hindi": "खेड", "regional": { "script": "marathi", "text": "खेड" }, "km": 98.3 }, { "code": "CHI", "name": "Chiplun", "hindi": "चिपलून", "regional": { "script": "marathi", "text": "चिपळूण" }, "km": 127.9 }, { "code": "SGR", "name": "Sangameshwar Road", "hindi": "संगमेश्र्वर", "regional": { "script": "marathi", "text": "संगमेश्वर रोड" }, "km": 170.3 }
     ],
     "features": [ { "type": "tunnel", "name": "Natuwadi Tunnel", "km": 76.7, "kmApprox": true, "lengthM": 4389, "src": [ "konkan:K2" ] }, { "type": "tunnel", "name": "Sawarda Tunnel", "km": 142, "kmApprox": true, "lengthM": 3429, "src": [ "konkan:K2" ] }, { "type": "tunnel", "name": "Karbude Tunnel", "km": 190.2, "kmApprox": true, "lengthM": 6506, "src": [ "konkan:K2", "konkan:K3" ] }
     ],
     "src": [ "konkan:K1", "konkan:K2", "konkan:K3", "konkan:K4", "konkan:K5"
     ]
    },
    {
     "from": "RN",
     "to": "MAO",
     "realKm": 238.86,
     "maxKmh": 120,
     "double": false,
     "electrified": true,
     "terrain": "forest",
     "stations": [ { "code": "RAJP", "name": "Rajapur Road", "hindi": "राजापुर रोड़", "regional": { "script": "marathi", "text": "राजापूर रोड" }, "km": 63.8 }, { "code": "KKW", "name": "Kankavli", "hindi": "कणकवली", "regional": { "script": "marathi", "text": "कणकवली" }, "km": 111.3 }, { "code": "KUDL", "name": "Kudal", "hindi": "कुडाल", "regional": { "script": "marathi", "text": "कुडाळ" }, "km": 139.4 }, { "code": "SWV", "name": "Sawantwadi Road", "hindi": "सावंतवाड़ी रोड़", "regional": { "script": "marathi", "text": "सावंतवाडी" }, "km": 160.3 }, { "code": "THVM", "name": "Thivim", "hindi": "तिविम", "km": 192.8 }
     ],
     "features": [ { "type": "bridge", "name": "Panval Nadi viaduct", "km": 6.4, "kmApprox": true, "lengthM": 424, "src": [ "konkan:K2", "konkan:K3", "konkan:K12" ] }, { "type": "tunnel", "name": "Tike Tunnel", "km": 14.1, "kmApprox": true, "lengthM": 4077, "src": [ "konkan:K2" ] }, { "type": "tunnel", "name": "Berdewadi Tunnel", "km": 35, "kmApprox": true, "lengthM": 4000, "src": [ "konkan:K2" ] }, { "type": "bridge", "name": "Mandovi bridge", "km": 201.5, "kmApprox": true, "src": [ "konkan:K2", "konkan:K3" ] }, { "type": "bridge", "name": "Zuari bridge", "km": 218.2, "kmApprox": true, "src": [ "konkan:K2", "konkan:K3" ] }
     ],
     "src": [ "konkan:K1", "konkan:K2", "konkan:K3", "konkan:K5", "konkan:K7"
     ]
    },
    {
     "from": "MAO",
     "to": "BTJL",
     "realKm": 168.28,
     "maxKmh": 120,
     "double": false,
     "electrified": true,
     "terrain": "coast",
     "stations": [ { "code": "KAWR", "name": "Karwar", "hindi": "कारवार", "km": 58.6 }, { "code": "KT", "name": "Kumta", "hindi": "कुमटा", "km": 113.6 }, { "code": "HNA", "name": "Honnavar", "hindi": "होन्नावर", "km": 127.3 }, { "code": "MRDW", "name": "Murdeshwar", "hindi": "मुरुदेश्र्वर", "km": 153.5 }
     ],
     "features": [ { "type": "tunnel", "name": "Barcem Tunnel", "km": 24.5, "kmApprox": true, "lengthM": 3343, "src": [ "konkan:K2" ] }, { "type": "bridge", "name": "Kali bridge", "km": 54.7, "kmApprox": true, "src": [ "konkan:K2" ] }, { "type": "tunnel", "name": "Karwar Tunnel", "km": 65.4, "kmApprox": true, "lengthM": 2950, "src": [ "konkan:K2" ] }, { "type": "bridge", "name": "Sharavathi bridge", "km": 136.3, "kmApprox": true, "lengthM": 2066, "src": [ "konkan:K2", "konkan:K3" ] }
     ],
     "src": [ "konkan:K1", "konkan:K2", "konkan:K3", "konkan:K5"
     ]
    },
    {
     "from": "BTJL",
     "to": "MAJN",
     "realKm": 144.72,
     "maxKmh": 120,
     "double": false,
     "electrified": true,
     "terrain": "coast",
     "stations": [ { "code": "KUDA", "name": "Kundapura", "hindi": "कुन्दापुरा", "km": 49.3 }, { "code": "UD", "name": "Udupi", "hindi": "उडुपि", "km": 81.2 }, { "code": "MULK", "name": "Mulki", "hindi": "मुल्की", "km": 114.1 }
     ],
     "features": [],
     "src": [ "konkan:K1", "konkan:K2", "konkan:K5", "konkan:K11"
     ]
    }
   ]
  }
 ]
};
