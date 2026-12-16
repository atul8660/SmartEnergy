import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import mqtt from 'mqtt';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const manifestPath = path.resolve(__dirname, 'devices.manifest.json');

const API_URL = process.env.SIMULATOR_API_URL ?? 'http://127.0.0.1:4000';
const INTERVAL_MS = Number(process.env.SIMULATOR_INTERVAL_MS ?? 60000);
const MQTT_ENABLED = (process.env.MQTT_ENABLED ?? 'false').toLowerCase() === 'true';
const MQTT_BROKER_URL = process.env.MQTT_BROKER_URL ?? 'mqtt://127.0.0.1:1883';

const args = new Set(process.argv.slice(2));
const runOnce = args.has('--once');
const injectSpike = args.has('--fault-spike');
const testDuplicate = args.has('--duplicate-test');

if (!fs.existsSync(manifestPath)) {
  console.error(
    '[Simulator] Missing devices.manifest.json. Run `npm run seed` first to register fixture devices.'
  );
  process.exit(1);
}

const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
const devices = manifest.devices;

const counters = new Map();
for (const d of devices) {
  counters.set(d.deviceCode, typeof d.lastCounter === 'number' ? d.lastCounter : 15000);
}

let mqttClient = null;
if (MQTT_ENABLED) {
  mqttClient = mqtt.connect(MQTT_BROKER_URL);
  mqttClient.on('connect', () => {
    console.log(`[Simulator] Connected to optional MQTT broker ${MQTT_BROKER_URL}`);
  });
}

function buildPayload(dev, tick) {
  const now = new Date();
  const hr = now.getUTCHours();
  const isOccupiedHours = hr >= 7 && hr <= 19;
  const messageId = `sim-${dev.deviceCode}-${now.getTime()}-${tick}`;
  const readings = [];

  if (dev.deviceType === 'SMART_METER') {
    let power = isOccupiedHours ? 42 + Math.sin(tick / 3) * 6 : 16 + Math.cos(tick / 4) * 2;
    if (injectSpike && dev.buildingCode === 'B-001') power = 76.5;
    const prevCounter = counters.get(dev.deviceCode) ?? 15000;
    const nextCounter = prevCounter + power / 60.0;
    counters.set(dev.deviceCode, nextCounter);
    readings.push(
      { metric: 'power_kw', value: Number(power.toFixed(2)), unit: 'kW' },
      { metric: 'energy_total_kwh', value: Number(nextCounter.toFixed(3)), unit: 'kWh' }
    );
  } else if (dev.deviceType === 'SUBMETER') {
    const power = isOccupiedHours ? 8.5 + (tick % 3) * 0.7 : 3.2;
    const prevCounter = counters.get(dev.deviceCode) ?? 3000;
    const nextCounter = prevCounter + power / 60.0;
    counters.set(dev.deviceCode, nextCounter);
    readings.push(
      { metric: 'power_kw', value: Number(power.toFixed(2)), unit: 'kW' },
      { metric: 'energy_total_kwh', value: Number(nextCounter.toFixed(3)), unit: 'kWh' }
    );
  } else if (dev.deviceType === 'TEMP_HUMIDITY_SENSOR') {
    readings.push(
      { metric: 'temperature_c', value: Number((23.4 + (tick % 5) * 0.2).toFixed(1)), unit: 'C' },
      { metric: 'humidity_pct', value: Number((47 + (tick % 4)).toFixed(1)), unit: '%' }
    );
  } else if (dev.deviceType === 'OCCUPANCY_SENSOR') {
    readings.push({
      metric: 'occupancy_state',
      value: dev.zoneName === 'Utility Core' ? 0 : isOccupiedHours ? 1 : 0,
      unit: 'state',
    });
  } else if (dev.deviceType === 'HVAC_MONITOR') {
    readings.push({
      metric: 'hvac_state',
      value: isOccupiedHours || dev.zoneName === 'Utility Core' ? 1 : 0,
      unit: 'state',
    });
  } else if (dev.deviceType === 'LIGHTING_MONITOR') {
    readings.push({
      metric: 'lighting_state',
      value: isOccupiedHours ? 1 : 0,
      unit: 'state',
    });
  }

  return {
    messageId,
    deviceId: dev.deviceCode,
    observedAt: now.toISOString(),
    source: 'simulated',
    readings,
  };
}

async function sendHttp(dev, payload) {
  const res = await fetch(`${API_URL}/api/telemetry`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-device-id': dev.deviceCode,
      'x-device-key': dev.deviceKey,
    },
    body: JSON.stringify(payload),
  });
  return res.status;
}

let tick = 0;
async function runSweep() {
  tick += 1;
  let ok = 0;
  let fail = 0;

  // Keep intentional offline test device dev-105 silent so offline detection remains demonstrable
  const activeDevices = devices.filter((d) => d.deviceCode !== 'dev-105');

  const batchSize = 20;
  for (let i = 0; i < activeDevices.length; i += batchSize) {
    const slice = activeDevices.slice(i, i + batchSize);
    await Promise.all(
      slice.map(async (dev) => {
        const payload = buildPayload(dev, tick);
        try {
          if (MQTT_ENABLED && mqttClient?.connected) {
            mqttClient.publish(
              `smartenergy/v1/devices/${dev.deviceCode}/telemetry`,
              JSON.stringify(payload),
              { qos: 1 }
            );
            ok += 1;
          } else {
            const status = await sendHttp(dev, payload);
            if (testDuplicate && dev.deviceCode === 'dev-101') {
              await sendHttp(dev, payload);
            }
            if (status >= 200 && status < 300) ok += 1;
            else fail += 1;
          }
        } catch {
          fail += 1;
        }
      })
    );
  }

  console.log(
    `[Simulator] Tick #${tick} (${MQTT_ENABLED ? 'MQTT' : 'HTTP'}): accepted=${ok}, failed=${fail}`
  );
}

await runSweep();
if (runOnce) {
  if (mqttClient) mqttClient.end(true);
  process.exit(0);
}

setInterval(() => {
  runSweep().catch((err) => console.error('[Simulator] Sweep error:', err));
}, INTERVAL_MS);

