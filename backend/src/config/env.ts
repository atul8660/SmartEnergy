import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, '../../../.env') });
dotenv.config({ path: path.resolve(__dirname, '../../.env') });

export const env = {
  port: Number(process.env.PORT ?? 4000),
  nodeEnv: process.env.NODE_ENV ?? 'development',
  corsOrigin: (process.env.CORS_ORIGIN ?? 'http://localhost:3000')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean),
  mongodbUri: process.env.MONGODB_URI ?? 'mongodb://127.0.0.1:27017/smartenergy_ai',
  jwtAccessSecret:
    process.env.JWT_ACCESS_SECRET ?? 'dev-access-secret-change-in-production-32chars',
  jwtRefreshSecret:
    process.env.JWT_REFRESH_SECRET ?? 'dev-refresh-secret-change-in-production-32chars',
  jwtAccessTtlSeconds: Number(process.env.JWT_ACCESS_TTL_SECONDS ?? 900),
  jwtRefreshTtlSeconds: Number(process.env.JWT_REFRESH_TTL_SECONDS ?? 604800),
  mlServiceUrl: process.env.ML_SERVICE_URL ?? 'http://127.0.0.1:8000',
  mlTimeoutMs: Number(process.env.ML_TIMEOUT_MS ?? 5000),
  mqttEnabled: (process.env.MQTT_ENABLED ?? 'false').toLowerCase() === 'true',
  mqttBrokerUrl: process.env.MQTT_BROKER_URL ?? 'mqtt://127.0.0.1:1883',
  deviceOfflineTimeoutSeconds: Number(process.env.DEVICE_OFFLINE_TIMEOUT_SECONDS ?? 300),
  exportDir: path.resolve(
    process.env.EXPORT_DIR ?? path.resolve(__dirname, '../../exports')
  ),
  disableRateLimit: (process.env.DISABLE_RATE_LIMIT ?? 'false').toLowerCase() === 'true',
};

