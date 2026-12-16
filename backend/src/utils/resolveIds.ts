import { HydratedDocument } from 'mongoose';
import { Building, IBuilding } from '../models/Building.js';
import { Device, IDevice } from '../models/Device.js';
import { AppError, isValidObjectIdString } from './errors.js';

export async function resolveBuilding(
  idOrCode: string
): Promise<HydratedDocument<IBuilding>> {
  const doc = isValidObjectIdString(idOrCode)
    ? await Building.findById(idOrCode)
    : await Building.findOne({ building_code: idOrCode });
  if (!doc) {
    throw new AppError(404, 'NOT_FOUND', 'Building not found');
  }
  return doc;
}

export async function resolveDevice(idOrCode: string): Promise<HydratedDocument<IDevice>> {
  const doc = isValidObjectIdString(idOrCode)
    ? await Device.findById(idOrCode)
    : await Device.findOne({ device_code: idOrCode });
  if (!doc) {
    throw new AppError(404, 'NOT_FOUND', 'Device not found');
  }
  return doc;
}
