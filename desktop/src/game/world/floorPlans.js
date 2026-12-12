// Platform floor plans (what stands on each platform), handed from the station
// builder (Station.jsx) to the crowds (Crowds.jsx). Station components render
// before <Crowds /> in RouteWorld, so the plan is ready when the crowd is built;
// if it is missing, crowds simply place people without obstacles.
const plans = new Map();

export function setFloorPlan(stationId, mode, floor) {
  plans.set(`${stationId}|${mode}`, floor);
}

export function getFloorPlan(stationId, mode) {
  return plans.get(`${stationId}|${mode}`) ?? null;
}
