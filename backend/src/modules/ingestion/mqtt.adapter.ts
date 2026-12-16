import mqtt, { MqttClient } from 'mqtt';
import { env } from '../../config/env.js';
import { Device } from '../../models/Device.js';
import { ingestHeartbeat, ingestTelemetry } from './ingestion.service.js';

let mqttClient: MqttClient | null = null;

/**
 * Optional local MQTT broker subscriber (Section 11 & 35).
 * Remains disabled unless MQTT_ENABLED=true.
 */
export function startOptionalMqttAdapter(): void {
  if (!env.mqttEnabled) {
    return;
  }

  try {
    mqttClient = mqtt.connect(env.mqttBrokerUrl, {
      reconnectPeriod: 5000,
    });

    mqttClient.on('connect', () => {
      console.log(`[MQTT] Connected to optional broker at ${env.mqttBrokerUrl}`);
      mqttClient?.subscribe('smartenergy/v1/devices/+/telemetry', { qos: 1 });
      mqttClient?.subscribe('smartenergy/v1/devices/+/heartbeat', { qos: 1 });
    });

    mqttClient.on('message', async (topic, payloadBuffer, packet) => {
      // Ignore retained telemetry replays upon reconnect (Section 11)
      if (packet.retain) return;

      const match = /^smartenergy\/v1\/devices\/([^/]+)\/(telemetry|heartbeat)$/.exec(
        topic
      );
      if (!match) return;

      const [, deviceCode, msgType] = match;
      try {
        const device = await Device.findOne({ device_code: deviceCode });
        if (!device || device.status === 'DISABLED' || device.status === 'ARCHIVED') {
          return;
        }
        const parsed = JSON.parse(payloadBuffer.toString('utf8'));
        if (msgType === 'telemetry') {
          await ingestTelemetry(device, parsed);
        } else {
          await ingestHeartbeat(device);
        }
      } catch (err) {
        console.warn('[MQTT] Rejected message', {
          deviceCode,
          msgType,
          reason: err instanceof Error ? err.message : 'Invalid payload',
        });
      }
    });

    mqttClient.on('error', (err) => {
      console.warn('[MQTT] Broker warning:', err.message);
    });
  } catch (err) {
    console.warn('[MQTT] Optional adapter failed to initialize:', err);
  }
}

export function stopOptionalMqttAdapter(): void {
  if (mqttClient) {
    mqttClient.end(true);
    mqttClient = null;
  }
}

