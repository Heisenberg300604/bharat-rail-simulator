// Biome kits: ground colours and what grows/stands beside the line. Each route
// picks one (route.scenery.biome). Weights are relative; densities 0…1+.
export const BIOMES = {
  // Gangetic plain: neem and eucalyptus, wheat and mustard, brick villages
  plains: {
    ground: { grass: '#9aa865', dust: '#c2b48a', rock: '#8d8573', cut: '#a8946e', sand: '#d6c69c', bed: '#8f8466', far: '#a9ad76' },
    trees: { round: 0.62, tall: 0.33, palm: 0.05 },
    treeDensity: 0.6,
    fieldDensity: 0.7,
    fields: ['#d9c037', '#cfb52e', '#7aa03e', '#6b9136', '#8c6f49', '#9fad55', '#5f8a33'],
    buildingDensity: 1,
    plaster: ['#f4ead2', '#f6d6c8', '#d6e6ee', '#f3e7a6', '#ececec', '#e3c39f', '#d3e2c0', '#f6dcdc', '#e9e0f0'],
    rocks: 0,
    ponds: 0.04,
    water: '#4f7b78',
  },
  // Western Ghats in the monsoon: dense green, black basalt, few houses
  ghats: {
    ground: { grass: '#5f8f3e', dust: '#7f9150', rock: '#57534b', cut: '#615a50', sand: '#8c8466', bed: '#4d4a40', far: '#6c8d4c' },
    trees: { round: 0.78, tall: 0.12, palm: 0.1 },
    treeDensity: 1.05,
    fieldDensity: 0.12,
    fields: ['#7fb34a', '#6ea13f', '#8fbf55'],
    buildingDensity: 0.35,
    plaster: ['#f1ece0', '#e8d9b5', '#d9e4ea', '#f0d6c4'],
    rocks: 0.7,
    ponds: 0,
    water: '#4b6e66',
  },
  // Konkan: red laterite, coconut palms, paddy, Goan houses with tiled roofs
  konkan: {
    ground: { grass: '#7aa04c', dust: '#a8603f', rock: '#8a4a32', cut: '#a2532f', sand: '#d8c08f', bed: '#6e5a45', far: '#86995a' },
    trees: { round: 0.42, tall: 0.08, palm: 0.5 },
    treeDensity: 0.95,
    fieldDensity: 0.4,
    fields: ['#8fbf4a', '#a6c95a', '#76a03c', '#9cb85a'],
    buildingDensity: 0.6,
    plaster: ['#f4f0e6', '#f2d36b', '#e8e2d0', '#9fc7d6', '#e9b8a0', '#f1f1ea'],
    rocks: 0.25,
    ponds: 0.05,
    water: '#3f6f74',
  },
  // Tamil Nadu coast: sand, coconut palms, thorny scrub, fishing villages
  coastal: {
    ground: { grass: '#a3a76a', dust: '#d9cb9c', rock: '#9c9280', cut: '#bfae86', sand: '#eadfb9', bed: '#b8a77e', far: '#c4bb8c' },
    trees: { round: 0.3, tall: 0.04, palm: 0.66 },
    treeDensity: 0.55,
    fieldDensity: 0.08,
    fields: ['#b4b06a', '#9fa65c'],
    buildingDensity: 0.45,
    plaster: ['#f6f1e2', '#e6f0f2', '#f3e2a8', '#cfe6d8', '#f4d7cf', '#bcd7ea'],
    rocks: 0.05,
    ponds: 0,
    water: '#2f7f8c',
  },
  // Bengal delta: paddy, ponds, banana and coconut, dense brick settlements
  bengal: {
    ground: { grass: '#78a948', dust: '#a49d64', rock: '#7d7563', cut: '#9a8a64', sand: '#c9b98a', bed: '#6f6a50', far: '#80a252' },
    trees: { round: 0.45, tall: 0.07, palm: 0.48 },
    treeDensity: 0.95,
    fieldDensity: 0.75,
    fields: ['#8cc04c', '#a2c85a', '#c9c25a', '#79a83e', '#6c9a38'],
    buildingDensity: 1.25,
    plaster: ['#e9dcc3', '#c9a27a', '#b25a40', '#f0e6d2', '#d9e3d0', '#e6cfa6'],
    rocks: 0,
    ponds: 0.55,
    water: '#4a6f62',
  },
  // ---- Bharat Network regions (N6). Colours are game choices after photos of each
  // region, not measured. `kit` = the rich-scenery tables (houses, trees, worship) to borrow.
  // Chambal ravines: eroded ochre badlands, thorn scrub, few fields
  ravines: {
    kit: 'plains',
    ground: { grass: '#a59a62', dust: '#b98f62', rock: '#9a7452', cut: '#a8805a', sand: '#d1b58a', bed: '#8a7052', far: '#b1a170' },
    trees: { round: 0.72, tall: 0.2, palm: 0.08 },
    treeDensity: 0.4,
    fieldDensity: 0.3,
    fields: ['#cdb75a', '#a99a55', '#8c7a4f'],
    buildingDensity: 0.45,
    plaster: ['#e6d2b0', '#d9c19c', '#efe3cc', '#c99f7c'],
    rocks: 0.35,
    ponds: 0,
    water: '#56736a',
  },
  // Bundelkhand / Deccan scrub: rocky outcrops, dry grass, scattered trees
  scrub: {
    kit: 'plains',
    ground: { grass: '#a7a066', dust: '#bfae84', rock: '#87807a', cut: '#9e8f74', sand: '#cfc09a', bed: '#857a64', far: '#aaa577' },
    trees: { round: 0.75, tall: 0.15, palm: 0.1 },
    treeDensity: 0.45,
    fieldDensity: 0.35,
    fields: ['#bfb05a', '#a3a25a', '#8e8a55', '#c7a95a'],
    buildingDensity: 0.55,
    plaster: ['#efe6d2', '#e3d4b8', '#d8e2e6', '#f0dcc8'],
    rocks: 0.65,
    ponds: 0.02,
    water: '#4f6f6c',
  },
  // Central-India forest (Satpura): sal and teak, low hills, tribal hamlets
  forest: {
    kit: 'ghats',
    ground: { grass: '#6e8a44', dust: '#8d8a5a', rock: '#6b6458', cut: '#7a6a52', sand: '#a99a76', bed: '#5c5444', far: '#728d4e' },
    trees: { round: 0.7, tall: 0.28, palm: 0.02 },
    treeDensity: 1.25,
    fieldDensity: 0.12,
    fields: ['#8fae55', '#a4b45f'],
    buildingDensity: 0.3,
    plaster: ['#e8dcc0', '#d8c3a0', '#efe7d6'],
    rocks: 0.35,
    ponds: 0.03,
    water: '#4a6a60',
  },
  // Vidarbha black-soil cotton country: dark fields, cotton, flat
  blacksoil: {
    kit: 'plains',
    ground: { grass: '#8d9a5c', dust: '#6e6352', rock: '#5f5a52', cut: '#5a4e42', sand: '#a99a7c', bed: '#4f473d', far: '#8f9662' },
    trees: { round: 0.7, tall: 0.25, palm: 0.05 },
    treeDensity: 0.5,
    fieldDensity: 0.85,
    fields: ['#3e3630', '#4a4038', '#dfe0cf', '#7f9a4a', '#5a4d42', '#c9c7a5'],
    buildingDensity: 0.7,
    plaster: ['#f1e8d4', '#e2ecf0', '#f2dcc8', '#e8e8e0'],
    rocks: 0.05,
    ponds: 0.03,
    water: '#4f6f6c',
  },
  // Godavari / Krishna delta: bright paddy, palms, canals, tiled villages
  delta: {
    kit: 'coastal',
    ground: { grass: '#7fad4a', dust: '#a9a070', rock: '#8a8270', cut: '#9a8a66', sand: '#d1c49a', bed: '#73694f', far: '#86a85a' },
    trees: { round: 0.42, tall: 0.06, palm: 0.52 },
    treeDensity: 0.85,
    fieldDensity: 0.85,
    fields: ['#8fc94c', '#a6d45a', '#79b43e', '#b9cf62'],
    buildingDensity: 0.8,
    plaster: ['#f4efe2', '#f2d9a8', '#d8ecf0', '#f3d0c4', '#e5f0d8'],
    rocks: 0,
    ponds: 0.45,
    water: '#3f7a74',
  },
  // Odisha coast plain: paddy, coconut groves, ponds
  odisha: {
    kit: 'bengal',
    ground: { grass: '#7aab49', dust: '#ac9f6a', rock: '#857c66', cut: '#a08a62', sand: '#d2c294', bed: '#716a4e', far: '#82a656' },
    trees: { round: 0.45, tall: 0.05, palm: 0.5 },
    treeDensity: 0.9,
    fieldDensity: 0.75,
    fields: ['#8cc44c', '#a3cd5a', '#78ab3e', '#c2c65a'],
    buildingDensity: 0.85,
    plaster: ['#efe6d0', '#e8c9a0', '#dce8e4', '#f2e2c8', '#c9a27a'],
    rocks: 0,
    ponds: 0.5,
    water: '#466f64',
  },
  // Bengaluru / Rayalaseema plateau: red soil, granite boulders
  plateau: {
    kit: 'coastal',
    ground: { grass: '#98a05e', dust: '#b5764e', rock: '#8f8a84', cut: '#a8643e', sand: '#cfa57c', bed: '#7c5a44', far: '#9ea36c' },
    trees: { round: 0.72, tall: 0.12, palm: 0.16 },
    treeDensity: 0.55,
    fieldDensity: 0.4,
    fields: ['#9fb45a', '#c7b05a', '#7f9a46', '#a9643e'],
    buildingDensity: 0.6,
    plaster: ['#f3ede0', '#e7d8f0', '#d8eef0', '#f2dcc0', '#f0c8c8'],
    rocks: 0.9,
    ponds: 0.04,
    water: '#4a7470',
  },
};

export function biomeFor(route) {
  return BIOMES[route.scenery?.biome] ?? BIOMES.plains;
}
