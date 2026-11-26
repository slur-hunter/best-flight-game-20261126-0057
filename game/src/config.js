// Meridian Bay Air Rally — every tunable number in one place.
// Units: metres, seconds, radians. Speeds are m/s; the HUD shows knots and feet.
export const VIEW = { width: 1280, height: 720, fovDeg: 68 };
export const STEP = 1 / 60;

export const PLANE = {
  startX: 600, startY: -600, startZ: 260,
  startHeading: 0, // 0 = north, turning east
  minSpeed: 38, cruiseSpeed: 118, maxSpeed: 168, boostSpeed: 196,
  accel: 26, brakeDecel: 42,
  maxRoll: 1.05, maxPitchUp: 0.5, maxPitchDown: -0.42,
  rollRate: 2.6, pitchRate: 1.5,
  turnRate: 0.62, // heading change per second at full bank
  stallSpeed: 58, // below this the nose drops and STALL lights up
  fuelCapacity: 100,
  fuelBurnIdle: 0.16, fuelBurnFull: 0.95, fuelBurnBoost: 1.6,
  hullMax: 100,
  gearSpeedMax: 95, // above this, landing gear rips the approach
};

export const WORLD = {
  // Coastline: sea where x < coastX(y); land where x >= coastX(y).
  coastBase: -500, coastAmp: 320, coastWave: 1 / 900,
  // Meridian Intl runway: heading north, centred at (1200, 2500).
  runway: { x: 1200, y: 2500, length: 900, width: 46, heading: 0 },
  // Island strips (short runways) for the Island Hop mission.
  islands: [
    { x: -1250, y: 700, heading: 0.35, length: 520, width: 40, name: 'GULL ISLE' },
    { x: -1650, y: 2500, heading: -0.3, length: 520, width: 40, name: 'TIDE ISLE' },
    { x: -950, y: 4300, heading: 0.15, length: 560, width: 40, name: 'LANTERN ISLE' },
  ],
  lighthouse: { x: -430, y: 3200, height: 58 },
  city: { x: 300, y: 1500, radius: 520, buildings: 40 },
  mountainRidgeX: 4200, // peaks run north along this line, east edge of the map
  bounds: 6500, // soft map edge; flying past it turns the plane gently home
};

export const MISSIONS = [
  {
    id: 'rally', name: 'RING RALLY', short: '1 · RING RALLY',
    blurb: 'Thread 12 glowing rings along the bay against the clock. Each ring pays 250 and adds time.',
    timeLimit: 240, rings: 12,
  },
  {
    id: 'islands', name: 'ISLAND HOP', short: '2 · ISLAND HOP',
    blurb: 'Land on three island strips in order, then bring her home to Meridian Intl. Landings refuel and repair.',
    timeLimit: 420, rings: 0,
  },
  {
    id: 'storm', name: 'STORM COURIER', short: '3 · STORM COURIER',
    blurb: 'Thread six checkpoints between thunderheads and land at Meridian Intl. Storms bite: stay clear.',
    timeLimit: 300, rings: 6,
  },
];

export const SCORES = {
  ring: 250, checkpoint: 200, landing: 500, missionComplete: 1000,
  nearMiss: 50, timeBonusPerSecond: 10,
};

export const COLORS = {
  skyTop: '#1c4d8f', skyMid: '#5f9fd0', skyHorizon: '#ffd9a0',
  seaDeep: '#0d4d7a', seaShallow: '#1e7fa8',
  landNear: '#3f7a3a', landFar: '#6d8f5a', landDry: '#a08a56',
  cityRoof: '#5a5f6e', cityWall: '#8d93a5', cityLit: '#ffd27a',
  runway: '#2b2e36', runwayMark: '#f2f2e8',
  ringNext: '#ffc233', ringLater: '#37c8e8', ringDone: '#59d867',
  storm: '#3a3f4d', stormCore: '#23262f',
};
