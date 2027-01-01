// The Hindi station announcements: every line, its id and its voice. `node scripts/announcements/lines.mjs`
// prints them as JSON for record.py, which makes public/assets/audio/announcements/*.mp3.
// No official script was found: the wording follows the familiar spoken pattern and is a game reconstruction.
// Ids: `<kind>-<STATION CODE>` for lines that name a station, plain names for the rest. The game picks them in
// src/game/audio/stationAnnouncer.js; keep the ids there in step (stationAnnouncer.test.js checks the files exist).
import { NETWORK } from '../../src/game/network/indiaNetwork.js';
import { ROUTE_DEFS } from '../../src/game/routes/index.js';

const HEAD = 'यात्रीगण कृपया ध्यान दें। ';
/** Spoken names where the board name would be read badly. */
const SAY = {
  DDU: 'पंडित दीनदयाल उपाध्याय जंक्शन',
  SBC: 'क्रांतिवीर संगोल्ली रायण्णा बेंगलुरु',
  VSKP: 'विशाखापट्टनम',
  GMO: 'गोमो जंक्शन',
  VGLJ: 'वीरांगना लक्ष्मीबाई झाँसी',
  CSMT: 'छत्रपति शिवाजी महाराज टर्मिनस, मुंबई',
  MAS: 'चेन्नई सेंट्रल',
  RN: 'रत्नागिरी',
  MAJN: 'मंगलुरु जंक्शन',
};

const names = new Map();
const origins = new Set();
const destinations = new Set();
for (const h of Object.values(NETWORK.hubs)) {
  names.set(h.code, h.hindi);
  origins.add(h.code);
  destinations.add(h.code); // network legs run either way
}
for (const def of Object.values(ROUTE_DEFS)) {
  const st = def.stations;
  for (const s of st) if (!names.has(s.code)) names.set(s.code, s.hindi);
  origins.add(st[0].code);
  destinations.add(st[st.length - 1].code);
}

const WOMEN = ['hf_alpha', 'hf_beta'];
const MEN = ['hm_omega', 'hm_psi'];
export const LINES = [];
let n = 0;
const add = (id, text, voices = WOMEN) => LINES.push({ id, text: HEAD + text, voice: voices[n++ % voices.length] });

for (const [code, name] of names) {
  const N = SAY[code] ?? name;
  add(`w-${code}`, `${N}${/जंक्शन|टर्मिनस|सेंट्रल/.test(N) ? '' : ' स्टेशन'} पर आपका हार्दिक स्वागत है। भारतीय रेल आपकी सुखद यात्रा की कामना करती है।`, ['hf_alpha']); // the clearer voice for station names
  if (destinations.has(code)) {
    add(`to-${code}`, `${N} को जाने वाली गाड़ी, थोड़ी ही देर में प्लेटफ़ॉर्म संख्या एक पर आ रही है।`);
    add(`st-${code}`, `${N} को जाने वाली गाड़ी, प्लेटफ़ॉर्म संख्या एक पर खड़ी है, और शीघ्र ही प्रस्थान करेगी।`);
    add(`lt-${code}`, `${N} को जाने वाली गाड़ी, अपने निर्धारित समय से कुछ देरी से चल रही है। आपको हुई असुविधा के लिए हमें खेद है।`);
  }
  if (origins.has(code)) add(`fr-${code}`, `${N} से आने वाली गाड़ी, थोड़ी ही देर में प्लेटफ़ॉर्म संख्या एक पर आ रही है।`);
}

// other trains: big cities only, never a train number or a real train's name
const CITIES = { NDLS: 'नई दिल्ली', HWH: 'हावड़ा', MMCT: 'मुंबई सेंट्रल', MAS: 'चेन्नई सेंट्रल', PUNE: 'पुणे', BPL: 'भोपाल', PRYJ: 'प्रयागराज', NGP: 'नागपुर', PNBE: 'पटना', LKO: 'लखनऊ', JP: 'जयपुर', ADI: 'अहमदाबाद' };
const OTHER = [
  (c) => `${c} को जाने वाली एक्सप्रेस गाड़ी, थोड़ी ही देर में प्लेटफ़ॉर्म संख्या दो पर आ रही है।`,
  (c) => `${c} से आने वाली गाड़ी, अपने निर्धारित समय से बीस मिनट की देरी से चल रही है। आपको हुई असुविधा के लिए हमें खेद है।`,
  (c) => `${c} को जाने वाली गाड़ी, अपने निर्धारित समय पर चल रही है।`,
  (c) => `${c} को जाने वाली गाड़ी के यात्रियों से अनुरोध है, कि वे गाड़ी आने से पहले अपने डिब्बे की स्थिति जान लें।`,
];
Object.entries(CITIES).forEach(([code, c], i) => add(`o-${code}`, OTHER[i % OTHER.length](c), [...MEN, ...WOMEN]));

add('platform-change', 'इस गाड़ी का प्लेटफ़ॉर्म बदल दिया गया है। गाड़ी अब दूसरे प्लेटफ़ॉर्म पर आएगी। कृपया सूचना पट्ट देखें।');
const GENERAL = {
  'g-edge': 'गाड़ी आने के समय कृपया प्लेटफ़ॉर्म के किनारे से दूर रहें।',
  'g-moving': 'चलती गाड़ी में चढ़ने या उतरने का प्रयास न करें। यह जानलेवा हो सकता है।',
  'g-tracks': 'रेल की पटरी पार न करें। एक प्लेटफ़ॉर्म से दूसरे प्लेटफ़ॉर्म पर जाने के लिए ऊपरी पुल का प्रयोग करें।',
  'g-footboard': 'गाड़ी की छत पर या पायदान पर यात्रा करना खतरनाक है, और दंडनीय अपराध भी है।',
  'g-luggage': 'कृपया अपने सामान की सुरक्षा स्वयं करें। चोरों और जेबकतरों से सावधान रहें।',
  'g-unclaimed': 'किसी भी लावारिस वस्तु को न छुएँ। इसकी सूचना तुरंत रेलवे पुलिस को दें।',
  'g-clean': 'स्टेशन को साफ़ रखने में हमारी सहायता करें। कूड़ा केवल कूड़ेदान में ही डालें।',
  'g-ticket': 'बिना टिकट यात्रा करना दंडनीय अपराध है। कृपया उचित टिकट लेकर ही यात्रा करें।',
  'g-smoke': 'रेल परिसर में धूम्रपान करना मना है।',
  'g-strangers': 'अनजान व्यक्तियों से खाने पीने की कोई भी वस्तु स्वीकार न करें।',
  'g-help': 'किसी भी सहायता के लिए, रेलवे हेल्पलाइन नंबर एक तीन नौ पर संपर्क करें।',
  'g-chain': 'बिना उचित कारण के खतरे की ज़ंजीर खींचना दंडनीय अपराध है।',
  'g-children': 'कृपया छोटे बच्चों का हाथ पकड़ कर रखें, और उन्हें पटरी के पास न जाने दें।',
  'g-fire': 'गाड़ी में पटाखे, गैस सिलेंडर या कोई भी ज्वलनशील वस्तु लेकर यात्रा न करें।',
  'g-selfie': 'चलती गाड़ी या रेल की पटरी के पास सेल्फ़ी न लें। आपका जीवन अनमोल है।',
  'g-seniors': 'वृद्ध, दिव्यांग और महिला यात्रियों को चढ़ने और उतरने में सहायता करें।',
};
for (const [id, text] of Object.entries(GENERAL)) add(id, text, [...MEN, ...WOMEN]);

if (process.argv[1]?.endsWith('lines.mjs')) console.log(JSON.stringify(LINES));
