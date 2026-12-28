// Shared references to 3D objects that several components need to read each
// frame (e.g. the cameras follow the locomotive). Plain module object = no
// React re-renders.
export const sceneRefs = {
  locomotive: null, // THREE.Group of the locomotive, updated every frame
  playerVehicles: null, // dynamic player rake vehicles (loco + coaches + rear cab) updated each frame by Train
  gl: null, // WebGLRenderer (for debug stats)
  contextLost: false, // true while the browser has taken the WebGL context away (GameCanvas)
  nextSignal: null, // next signal ahead, set only while a driver-school lesson runs (SimulationDriver)
  setupCsmMaterial: null, // wrap material for CSM cascades when shadowMode === 'csm' (Atmosphere)
  worldGen: null, // active RouteWorld worldGenClient + streamer coordinator (GameCanvas / SimulationDriver)
  cameraS: null, // active camera's route distance s, updated every frame (SimulationDriver)
  projectToRoute: null, // fast incremental route projection helper (SimulationDriver)
  postFxWarmup: null, // one-shot EffectComposer warmup behind loading cover (GameCanvas)
  setJumpVeil: null, // toggle jump-veil overlay on camera jumps > 150 m (GameCanvas)
  pantoAnchors: {}, // measured vehicle-space contact-strip anchors per electric loco id (Train -> ElectricSparksLayer)
  activePantoObj: null, // live THREE.Object3D at raised Vande Bharat trailer-car carbon strip (Train -> ElectricSparksLayer)
  pantoTouchObj: null, // live head mesh that just contacted the 5.50 m OHE wire (Train -> ElectricSparksLayer)
  pantoTouchSeq: 0, // incremented each time a raising pantograph makes wire contact
};
