import { Router } from 'express';
import { z } from 'zod';
import { Building } from '../../models/Building.js';
import { BuildingUser } from '../../models/BuildingUser.js';
import { Device } from '../../models/Device.js';
import { Floor } from '../../models/Floor.js';
import { Zone } from '../../models/Zone.js';
import {
  assertBuildingAccess,
  requireAuth,
  requireRoles,
} from '../../middleware/auth.js';
import { sendSuccess } from '../../middleware/errorHandler.js';
import { recordAuditEvent } from '../../utils/audit.js';
import { AppError, isValidObjectIdString } from '../../utils/errors.js';
import { resolveBuilding } from '../../utils/resolveIds.js';
import { assertNoMongoOperators } from '../../utils/sanitize.js';

export const buildingsRouter = Router();
export const floorsRouter = Router();
export const zonesRouter = Router();

function isValidTimeZone(tz: string): boolean {
  try {
    Intl.DateTimeFormat(undefined, { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

const createBuildingSchema = z.object({
  buildingCode: z
    .string()
    .trim()
    .regex(/^[A-Za-z0-9_-]{2,24}$/)
    .optional(),
  name: z.string().trim().min(2).max(160),
  type: z.string().trim().min(2).max(80),
  address: z.string().trim().min(2).max(300),
  timezone: z.string().trim().refine(isValidTimeZone, 'Invalid IANA timezone'),
});

const updateBuildingSchema = z.object({
  name: z.string().trim().min(2).max(160).optional(),
  type: z.string().trim().min(2).max(80).optional(),
  address: z.string().trim().min(2).max(300).optional(),
  timezone: z.string().trim().refine(isValidTimeZone, 'Invalid IANA timezone').optional(),
  settings: z
    .object({
      working_hours_start: z.string().regex(/^\d{2}:\d{2}$/).optional(),
      working_hours_end: z.string().regex(/^\d{2}:\d{2}$/).optional(),
      working_days: z.array(z.number().int().min(1).max(7)).optional(),
      base_load_kw: z.number().min(0).max(100000).optional(),
      spike_threshold_kw: z.number().min(0).max(100000).optional(),
      comfort_temp_min_c: z.number().min(10).max(35).optional(),
      comfort_temp_max_c: z.number().min(10).max(40).optional(),
      inactivity_delay_minutes: z.number().int().min(1).max(240).optional(),
      default_dashboard_period: z.enum(['today', '7d', '30d']).optional(),
      notifications_in_app: z.boolean().optional(),
    })
    .optional(),
});

buildingsRouter.use(requireAuth);

buildingsRouter.get('/', async (req, res, next) => {
  try {
    const auth = req.auth!;
    const includeArchived = req.query.includeArchived === 'true';
    const filter: Record<string, unknown> = {
      _id: { $in: auth.assignedBuildingIds },
    };
    if (!includeArchived) {
      filter.status = 'ACTIVE';
    }

    const buildings = await Building.find(filter).sort({ building_code: 1 }).lean();
    const buildingIds = buildings.map((b) => b._id);

    const [floors, zones, devices] = await Promise.all([
      Floor.find({ building_id: { $in: buildingIds }, status: 'ACTIVE' }).lean(),
      Zone.find({ building_id: { $in: buildingIds }, status: 'ACTIVE' }).lean(),
      Device.find({ building_id: { $in: buildingIds }, status: { $ne: 'ARCHIVED' } }).lean(),
    ]);

    const items = buildings.map((b) => {
      const fCount = floors.filter((f) => String(f.building_id) === String(b._id)).length;
      const zCount = zones.filter((z) => String(z.building_id) === String(b._id)).length;
      const bDevices = devices.filter((d) => String(d.building_id) === String(b._id));
      const mainMeter = bDevices.find((d) => d.meter_role === 'MAIN');

      return {
        id: String(b._id),
        buildingCode: b.building_code,
        name: b.building_name,
        type: b.building_type,
        address: b.address,
        timezone: b.timezone,
        status: b.status,
        settings: b.settings,
        counts: {
          floors: fCount,
          zones: zCount,
          devices: bDevices.length,
          onlineDevices: bDevices.filter((d) => d.status === 'ONLINE').length,
        },
        mainMeter: mainMeter
          ? {
              deviceCode: mainMeter.device_code,
              name: mainMeter.name,
              status: mainMeter.status,
            }
          : null,
        createdAt: b.created_at,
      };
    });

    return sendSuccess(req, res, { items });
  } catch (err) {
    next(err);
  }
});

buildingsRouter.post('/', requireRoles('SYSTEM_ADMIN'), async (req, res, next) => {
  try {
    assertNoMongoOperators(req.body);
    const parsed = createBuildingSchema.parse(req.body);
    const auth = req.auth!;

    const count = await Building.countDocuments();
    const code = parsed.buildingCode ?? `B-${String(count + 1).padStart(3, '0')}`;

    const building = await Building.create({
      building_code: code,
      building_name: parsed.name,
      building_type: parsed.type,
      address: parsed.address,
      timezone: parsed.timezone,
      status: 'ACTIVE',
    });

    await BuildingUser.create({
      user_id: auth.userId,
      building_id: building._id,
      granted_by: auth.userId,
      granted_at: new Date(),
      active: true,
    });

    await recordAuditEvent({
      actorType: 'USER',
      actorId: String(auth.userId),
      buildingId: building._id,
      action: 'BUILDING_CREATED',
      resourceType: 'BUILDING',
      resourceId: String(building._id),
      outcome: 'SUCCESS',
      requestId: req.requestId,
      changeSummary: {
        buildingCode: building.building_code,
        name: building.building_name,
        timezone: building.timezone,
      },
    });

    return sendSuccess(
      req,
      res,
      {
        id: String(building._id),
        buildingCode: building.building_code,
        name: building.building_name,
        type: building.building_type,
        address: building.address,
        timezone: building.timezone,
        status: building.status,
        settings: building.settings,
      },
      201
    );
  } catch (err) {
    next(err);
  }
});

buildingsRouter.get('/:id', async (req, res, next) => {
  try {
    const building = await resolveBuilding(req.params.id);
    assertBuildingAccess(req.auth!, building._id);

    const [floors, zones, devices] = await Promise.all([
      Floor.find({ building_id: building._id }).sort({ floor_number: 1 }).lean(),
      Zone.find({ building_id: building._id }).sort({ zone_name: 1 }).lean(),
      Device.find({ building_id: building._id, status: { $ne: 'ARCHIVED' } })
        .select('-credential_hash')
        .lean(),
    ]);

    return sendSuccess(req, res, {
      id: String(building._id),
      buildingCode: building.building_code,
      name: building.building_name,
      type: building.building_type,
      address: building.address,
      timezone: building.timezone,
      status: building.status,
      settings: building.settings,
      floors: floors.map((f) => ({
        id: String(f._id),
        name: f.floor_name,
        floorNumber: f.floor_number,
        status: f.status,
        zones: zones
          .filter((z) => String(z.floor_id) === String(f._id))
          .map((z) => ({
            id: String(z._id),
            name: z.zone_name,
            zoneType: z.zone_type,
            isLifeSafety: z.is_life_safety,
            capacity: z.capacity,
            status: z.status,
            deviceCount: devices.filter((d) => String(d.zone_id) === String(z._id)).length,
          })),
        deviceCount: devices.filter((d) => String(d.floor_id) === String(f._id)).length,
      })),
    });
  } catch (err) {
    next(err);
  }
});

buildingsRouter.put(
  '/:id',
  requireRoles('SYSTEM_ADMIN', 'BUILDING_ADMIN'),
  async (req, res, next) => {
    try {
      assertNoMongoOperators(req.body);
      const building = await resolveBuilding(req.params.id);
      assertBuildingAccess(req.auth!, building._id);

      const parsed = updateBuildingSchema.parse(req.body);
      const before = {
        name: building.building_name,
        timezone: building.timezone,
        settings: building.settings,
      };

      if (parsed.name !== undefined) building.building_name = parsed.name;
      if (parsed.type !== undefined) building.building_type = parsed.type;
      if (parsed.address !== undefined) building.address = parsed.address;
      if (parsed.timezone !== undefined) building.timezone = parsed.timezone;
      if (parsed.settings !== undefined) {
        building.settings = {
          ...building.settings,
          ...parsed.settings,
        };
      }

      await building.save();

      await recordAuditEvent({
        actorType: 'USER',
        actorId: String(req.auth!.userId),
        buildingId: building._id,
        action: 'BUILDING_UPDATED',
        resourceType: 'BUILDING',
        resourceId: String(building._id),
        outcome: 'SUCCESS',
        requestId: req.requestId,
        changeSummary: {
          before,
          after: {
            name: building.building_name,
            timezone: building.timezone,
            settings: building.settings,
          },
        },
      });

      return sendSuccess(req, res, {
        id: String(building._id),
        buildingCode: building.building_code,
        name: building.building_name,
        type: building.building_type,
        address: building.address,
        timezone: building.timezone,
        status: building.status,
        settings: building.settings,
      });
    } catch (err) {
      next(err);
    }
  }
);

buildingsRouter.delete(
  '/:id',
  requireRoles('SYSTEM_ADMIN', 'BUILDING_ADMIN'),
  async (req, res, next) => {
    try {
      const building = await resolveBuilding(req.params.id);
      assertBuildingAccess(req.auth!, building._id);

      const activeDevices = await Device.countDocuments({
        building_id: building._id,
        status: { $nin: ['DISABLED', 'ARCHIVED'] },
      });

      const confirm = req.query.confirm === 'true' || req.body?.confirm === true;
      if (activeDevices > 0 && !confirm) {
        throw new AppError(
          409,
          'ACTIVE_DEVICES_PRESENT',
          `Building has ${activeDevices} active devices; pass confirm=true to archive building and disable active ingestion`
        );
      }

      building.status = 'ARCHIVED';
      await building.save();

      if (activeDevices > 0) {
        await Device.updateMany(
          { building_id: building._id, status: { $ne: 'ARCHIVED' } },
          { $set: { status: 'DISABLED' } }
        );
      }

      await recordAuditEvent({
        actorType: 'USER',
        actorId: String(req.auth!.userId),
        buildingId: building._id,
        action: 'BUILDING_ARCHIVED',
        resourceType: 'BUILDING',
        resourceId: String(building._id),
        outcome: 'SUCCESS',
        requestId: req.requestId,
        changeSummary: { activeDevicesDisabled: activeDevices },
      });

      return sendSuccess(req, res, {
        id: String(building._id),
        status: building.status,
        activeDevicesDisabled: activeDevices,
      });
    } catch (err) {
      next(err);
    }
  }
);

const createFloorSchema = z.object({
  name: z.string().trim().min(1).max(100),
  floorNumber: z.number().int().min(-20).max(200),
});

buildingsRouter.get('/:id/floors', async (req, res, next) => {
  try {
    const building = await resolveBuilding(req.params.id);
    assertBuildingAccess(req.auth!, building._id);

    const floors = await Floor.find({ building_id: building._id })
      .sort({ floor_number: 1 })
      .lean();
    return sendSuccess(req, res, {
      items: floors.map((f) => ({
        id: String(f._id),
        buildingId: String(f.building_id),
        name: f.floor_name,
        floorNumber: f.floor_number,
        status: f.status,
      })),
    });
  } catch (err) {
    next(err);
  }
});

buildingsRouter.post(
  '/:id/floors',
  requireRoles('SYSTEM_ADMIN', 'BUILDING_ADMIN'),
  async (req, res, next) => {
    try {
      assertNoMongoOperators(req.body);
      const building = await resolveBuilding(req.params.id);
      assertBuildingAccess(req.auth!, building._id);

      if (building.status === 'ARCHIVED') {
        throw new AppError(409, 'BUILDING_ARCHIVED', 'Cannot add floors to an archived building');
      }

      const parsed = createFloorSchema.parse(req.body);
      const floor = await Floor.create({
        building_id: building._id,
        floor_name: parsed.name,
        floor_number: parsed.floorNumber,
        status: 'ACTIVE',
      });

      await recordAuditEvent({
        actorType: 'USER',
        actorId: String(req.auth!.userId),
        buildingId: building._id,
        action: 'FLOOR_CREATED',
        resourceType: 'FLOOR',
        resourceId: String(floor._id),
        outcome: 'SUCCESS',
        requestId: req.requestId,
        changeSummary: { name: floor.floor_name, floorNumber: floor.floor_number },
      });

      return sendSuccess(
        req,
        res,
        {
          id: String(floor._id),
          buildingId: String(floor.building_id),
          name: floor.floor_name,
          floorNumber: floor.floor_number,
          status: floor.status,
        },
        201
      );
    } catch (err) {
      next(err);
    }
  }
);

floorsRouter.use(requireAuth);

floorsRouter.put(
  '/:id',
  requireRoles('SYSTEM_ADMIN', 'BUILDING_ADMIN'),
  async (req, res, next) => {
    try {
      assertNoMongoOperators(req.body);
      if (!isValidObjectIdString(req.params.id)) {
        throw new AppError(400, 'INVALID_ID', 'Invalid floor identifier');
      }
      const floor = await Floor.findById(req.params.id);
      if (!floor) throw new AppError(404, 'NOT_FOUND', 'Floor not found');
      assertBuildingAccess(req.auth!, floor.building_id);

      const parsed = createFloorSchema.partial().parse(req.body);
      if (parsed.name !== undefined) floor.floor_name = parsed.name;
      if (parsed.floorNumber !== undefined) floor.floor_number = parsed.floorNumber;
      await floor.save();

      return sendSuccess(req, res, {
        id: String(floor._id),
        buildingId: String(floor.building_id),
        name: floor.floor_name,
        floorNumber: floor.floor_number,
        status: floor.status,
      });
    } catch (err) {
      next(err);
    }
  }
);

floorsRouter.delete(
  '/:id',
  requireRoles('SYSTEM_ADMIN', 'BUILDING_ADMIN'),
  async (req, res, next) => {
    try {
      if (!isValidObjectIdString(req.params.id)) {
        throw new AppError(400, 'INVALID_ID', 'Invalid floor identifier');
      }
      const floor = await Floor.findById(req.params.id);
      if (!floor) throw new AppError(404, 'NOT_FOUND', 'Floor not found');
      assertBuildingAccess(req.auth!, floor.building_id);

      floor.status = 'ARCHIVED';
      await floor.save();

      return sendSuccess(req, res, { id: String(floor._id), status: floor.status });
    } catch (err) {
      next(err);
    }
  }
);

const createZoneSchema = z.object({
  name: z.string().trim().min(1).max(120),
  zoneType: z.string().trim().min(1).max(60).optional(),
  isLifeSafety: z.boolean().optional(),
  capacity: z.number().int().min(1).max(10000).nullable().optional(),
});

floorsRouter.get('/:id/zones', async (req, res, next) => {
  try {
    if (!isValidObjectIdString(req.params.id)) {
      throw new AppError(400, 'INVALID_ID', 'Invalid floor identifier');
    }
    const floor = await Floor.findById(req.params.id);
    if (!floor) throw new AppError(404, 'NOT_FOUND', 'Floor not found');
    assertBuildingAccess(req.auth!, floor.building_id);

    const zones = await Zone.find({ floor_id: floor._id }).sort({ zone_name: 1 }).lean();
    return sendSuccess(req, res, {
      items: zones.map((z) => ({
        id: String(z._id),
        buildingId: String(z.building_id),
        floorId: String(z.floor_id),
        name: z.zone_name,
        zoneType: z.zone_type,
        isLifeSafety: z.is_life_safety,
        capacity: z.capacity,
        status: z.status,
      })),
    });
  } catch (err) {
    next(err);
  }
});

floorsRouter.post(
  '/:id/zones',
  requireRoles('SYSTEM_ADMIN', 'BUILDING_ADMIN'),
  async (req, res, next) => {
    try {
      assertNoMongoOperators(req.body);
      if (!isValidObjectIdString(req.params.id)) {
        throw new AppError(400, 'INVALID_ID', 'Invalid floor identifier');
      }
      const floor = await Floor.findById(req.params.id);
      if (!floor) throw new AppError(404, 'NOT_FOUND', 'Floor not found');
      assertBuildingAccess(req.auth!, floor.building_id);

      if (floor.status === 'ARCHIVED') {
        throw new AppError(409, 'FLOOR_ARCHIVED', 'Cannot add zones to an archived floor');
      }

      const parsed = createZoneSchema.parse(req.body);
      const zone = await Zone.create({
        building_id: floor.building_id,
        floor_id: floor._id,
        zone_name: parsed.name,
        zone_type: parsed.zoneType ?? 'GENERAL',
        is_life_safety: parsed.isLifeSafety ?? false,
        capacity: parsed.capacity ?? null,
        status: 'ACTIVE',
      });

      await recordAuditEvent({
        actorType: 'USER',
        actorId: String(req.auth!.userId),
        buildingId: floor.building_id,
        action: 'ZONE_CREATED',
        resourceType: 'ZONE',
        resourceId: String(zone._id),
        outcome: 'SUCCESS',
        requestId: req.requestId,
        changeSummary: { name: zone.zone_name, floorId: String(floor._id) },
      });

      return sendSuccess(
        req,
        res,
        {
          id: String(zone._id),
          buildingId: String(zone.building_id),
          floorId: String(zone.floor_id),
          name: zone.zone_name,
          zoneType: zone.zone_type,
          isLifeSafety: zone.is_life_safety,
          capacity: zone.capacity,
          status: zone.status,
        },
        201
      );
    } catch (err) {
      next(err);
    }
  }
);

zonesRouter.use(requireAuth);

zonesRouter.put(
  '/:id',
  requireRoles('SYSTEM_ADMIN', 'BUILDING_ADMIN'),
  async (req, res, next) => {
    try {
      assertNoMongoOperators(req.body);
      if (!isValidObjectIdString(req.params.id)) {
        throw new AppError(400, 'INVALID_ID', 'Invalid zone identifier');
      }
      const zone = await Zone.findById(req.params.id);
      if (!zone) throw new AppError(404, 'NOT_FOUND', 'Zone not found');
      assertBuildingAccess(req.auth!, zone.building_id);

      const parsed = createZoneSchema.partial().parse(req.body);
      if (parsed.name !== undefined) zone.zone_name = parsed.name;
      if (parsed.zoneType !== undefined) zone.zone_type = parsed.zoneType;
      if (parsed.isLifeSafety !== undefined) zone.is_life_safety = parsed.isLifeSafety;
      if (parsed.capacity !== undefined) zone.capacity = parsed.capacity;
      await zone.save();

      return sendSuccess(req, res, {
        id: String(zone._id),
        buildingId: String(zone.building_id),
        floorId: String(zone.floor_id),
        name: zone.zone_name,
        zoneType: zone.zone_type,
        isLifeSafety: zone.is_life_safety,
        capacity: zone.capacity,
        status: zone.status,
      });
    } catch (err) {
      next(err);
    }
  }
);

zonesRouter.delete(
  '/:id',
  requireRoles('SYSTEM_ADMIN', 'BUILDING_ADMIN'),
  async (req, res, next) => {
    try {
      if (!isValidObjectIdString(req.params.id)) {
        throw new AppError(400, 'INVALID_ID', 'Invalid zone identifier');
      }
      const zone = await Zone.findById(req.params.id);
      if (!zone) throw new AppError(404, 'NOT_FOUND', 'Zone not found');
      assertBuildingAccess(req.auth!, zone.building_id);

      zone.status = 'ARCHIVED';
      await zone.save();
      return sendSuccess(req, res, { id: String(zone._id), status: zone.status });
    } catch (err) {
      next(err);
    }
  }
);

