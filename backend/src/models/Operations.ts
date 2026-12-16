import mongoose, { Schema, Types } from 'mongoose';

export type AlertStatus = 'OPEN' | 'ACKNOWLEDGED' | 'RESOLVED';
export type AlertSeverity = 'INFO' | 'WARNING' | 'CRITICAL';

export interface IAlert {
  _id: Types.ObjectId;
  building_id: Types.ObjectId;
  device_id: Types.ObjectId | null;
  zone_id: Types.ObjectId | null;
  type: string;
  category: 'ENERGY' | 'DEVICE_HEALTH' | 'DATA_QUALITY' | 'AUTOMATION' | 'FORECAST';
  severity: AlertSeverity;
  title: string;
  description: string;
  status: AlertStatus;
  fingerprint: string;
  evidence: Record<string, unknown>;
  occurrence_count: number;
  version: number;
  acknowledged_by: Types.ObjectId | null;
  acknowledged_at: Date | null;
  resolved_by: Types.ObjectId | null;
  resolved_at: Date | null;
  resolution_note: string | null;
  last_seen: Date;
  created_at: Date;
  updated_at: Date;
}

const alertSchema = new Schema<IAlert>(
  {
    building_id: { type: Schema.Types.ObjectId, ref: 'Building', required: true },
    device_id: { type: Schema.Types.ObjectId, ref: 'Device', default: null },
    zone_id: { type: Schema.Types.ObjectId, ref: 'Zone', default: null },
    type: { type: String, required: true },
    category: {
      type: String,
      enum: ['ENERGY', 'DEVICE_HEALTH', 'DATA_QUALITY', 'AUTOMATION', 'FORECAST'],
      default: 'ENERGY',
      required: true,
    },
    severity: {
      type: String,
      enum: ['INFO', 'WARNING', 'CRITICAL'],
      default: 'WARNING',
      required: true,
    },
    title: { type: String, required: true },
    description: { type: String, required: true },
    status: {
      type: String,
      enum: ['OPEN', 'ACKNOWLEDGED', 'RESOLVED'],
      default: 'OPEN',
      required: true,
    },
    fingerprint: { type: String, required: true },
    evidence: { type: Schema.Types.Mixed, default: {} },
    occurrence_count: { type: Number, default: 1, required: true },
    version: { type: Number, default: 1, required: true },
    acknowledged_by: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    acknowledged_at: { type: Date, default: null },
    resolved_by: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    resolved_at: { type: Date, default: null },
    resolution_note: { type: String, default: null },
    last_seen: { type: Date, default: () => new Date(), required: true },
  },
  {
    collection: 'alerts',
    timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' },
  }
);

alertSchema.index({ building_id: 1, status: 1, created_at: -1 });
alertSchema.index(
  { fingerprint: 1 },
  { unique: true, partialFilterExpression: { status: { $in: ['OPEN', 'ACKNOWLEDGED'] } } }
);

export const Alert = mongoose.model<IAlert>('Alert', alertSchema);

export type RuleStatus = 'DRAFT' | 'APPROVED_SIMULATED' | 'ENABLED_PHYSICAL' | 'PAUSED';

export interface IAutomationRule {
  _id: Types.ObjectId;
  building_id: Types.ObjectId;
  device_id: Types.ObjectId;
  name: string;
  description: string;
  owner_id: Types.ObjectId;
  condition: {
    schedule_start?: string;
    schedule_end?: string;
    require_unoccupied?: boolean;
    inactivity_delay_minutes?: number;
    daylight_lux_min?: number;
  };
  action: {
    action_type: 'SWITCH_OFF' | 'DIM' | 'SET_MODE';
    target_level?: number;
    cooldown_minutes: number;
  };
  mode: 'SIMULATED' | 'PHYSICAL';
  status: RuleStatus;
  pause_reason: string | null;
  approved_by: Types.ObjectId | null;
  approved_at: Date | null;
  expires_at: Date | null;
  last_evaluated_at: Date | null;
  last_action_at: Date | null;
  version: number;
  created_at: Date;
  updated_at: Date;
}

const automationRuleSchema = new Schema<IAutomationRule>(
  {
    building_id: { type: Schema.Types.ObjectId, ref: 'Building', required: true, index: true },
    device_id: { type: Schema.Types.ObjectId, ref: 'Device', required: true },
    name: { type: String, required: true, trim: true },
    description: { type: String, required: true, trim: true },
    owner_id: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    condition: {
      schedule_start: { type: String },
      schedule_end: { type: String },
      require_unoccupied: { type: Boolean, default: true },
      inactivity_delay_minutes: { type: Number, default: 15 },
      daylight_lux_min: { type: Number },
    },
    action: {
      action_type: {
        type: String,
        enum: ['SWITCH_OFF', 'DIM', 'SET_MODE'],
        default: 'SWITCH_OFF',
        required: true,
      },
      target_level: { type: Number },
      cooldown_minutes: { type: Number, default: 15, required: true },
    },
    mode: {
      type: String,
      enum: ['SIMULATED', 'PHYSICAL'],
      default: 'SIMULATED',
      required: true,
    },
    status: {
      type: String,
      enum: ['DRAFT', 'APPROVED_SIMULATED', 'ENABLED_PHYSICAL', 'PAUSED'],
      default: 'DRAFT',
      required: true,
    },
    pause_reason: { type: String, default: null },
    approved_by: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    approved_at: { type: Date, default: null },
    expires_at: { type: Date, default: null },
    last_evaluated_at: { type: Date, default: null },
    last_action_at: { type: Date, default: null },
    version: { type: Number, default: 1, required: true },
  },
  {
    collection: 'automation_rules',
    timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' },
  }
);

export const AutomationRule = mongoose.model<IAutomationRule>(
  'AutomationRule',
  automationRuleSchema
);

export interface ICommand {
  _id: Types.ObjectId;
  command_id: string;
  building_id: Types.ObjectId;
  device_id: Types.ObjectId;
  rule_id: Types.ObjectId | null;
  mode: 'SIMULATED' | 'PHYSICAL';
  action_type: string;
  requested_by: Types.ObjectId;
  state: 'SIMULATED_EXECUTED' | 'BLOCKED' | 'REJECTED' | 'ACKNOWLEDGED' | 'FAILED' | 'EXPIRED';
  issued_at: Date;
  expires_at: Date;
  result: string;
  reason: string;
}

const commandSchema = new Schema<ICommand>(
  {
    command_id: { type: String, required: true, unique: true },
    building_id: { type: Schema.Types.ObjectId, ref: 'Building', required: true, index: true },
    device_id: { type: Schema.Types.ObjectId, ref: 'Device', required: true },
    rule_id: { type: Schema.Types.ObjectId, ref: 'AutomationRule', default: null },
    mode: { type: String, enum: ['SIMULATED', 'PHYSICAL'], required: true },
    action_type: { type: String, required: true },
    requested_by: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    state: {
      type: String,
      enum: ['SIMULATED_EXECUTED', 'BLOCKED', 'REJECTED', 'ACKNOWLEDGED', 'FAILED', 'EXPIRED'],
      required: true,
    },
    issued_at: { type: Date, default: () => new Date(), required: true },
    expires_at: { type: Date, required: true },
    result: { type: String, required: true },
    reason: { type: String, required: true },
  },
  { collection: 'commands' }
);

commandSchema.index({ building_id: 1, issued_at: -1 });

export const Command = mongoose.model<ICommand>('Command', commandSchema);

export interface IOverride {
  _id: Types.ObjectId;
  building_id: Types.ObjectId;
  device_id: Types.ObjectId;
  mode: 'SIMULATED' | 'PHYSICAL';
  requested_by: Types.ObjectId;
  state: 'ACTIVE' | 'EXPIRED' | 'REVOKED' | 'REJECTED';
  issued_at: Date;
  expires_at: Date;
  reason: string;
  result: string;
}

const overrideSchema = new Schema<IOverride>(
  {
    building_id: { type: Schema.Types.ObjectId, ref: 'Building', required: true },
    device_id: { type: Schema.Types.ObjectId, ref: 'Device', required: true },
    mode: { type: String, enum: ['SIMULATED', 'PHYSICAL'], required: true },
    requested_by: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    state: {
      type: String,
      enum: ['ACTIVE', 'EXPIRED', 'REVOKED', 'REJECTED'],
      default: 'ACTIVE',
      required: true,
    },
    issued_at: { type: Date, default: () => new Date(), required: true },
    expires_at: { type: Date, required: true },
    reason: { type: String, required: true },
    result: { type: String, required: true },
  },
  { collection: 'overrides' }
);

overrideSchema.index({ device_id: 1, state: 1, expires_at: 1 });

export const Override = mongoose.model<IOverride>('Override', overrideSchema);

export interface IAuditEvent {
  _id: Types.ObjectId;
  event_id: string;
  occurred_at: Date;
  actor_type: 'USER' | 'DEVICE' | 'SYSTEM';
  actor_id: string;
  building_id: Types.ObjectId | null;
  action: string;
  resource_type: string;
  resource_id: string;
  outcome: 'SUCCESS' | 'FAILURE' | 'DENIED';
  request_id: string;
  change_summary: Record<string, unknown>;
}

const auditEventSchema = new Schema<IAuditEvent>(
  {
    event_id: { type: String, required: true, unique: true },
    occurred_at: { type: Date, default: () => new Date(), required: true },
    actor_type: { type: String, enum: ['USER', 'DEVICE', 'SYSTEM'], required: true },
    actor_id: { type: String, required: true },
    building_id: { type: Schema.Types.ObjectId, ref: 'Building', default: null },
    action: { type: String, required: true },
    resource_type: { type: String, required: true },
    resource_id: { type: String, required: true },
    outcome: { type: String, enum: ['SUCCESS', 'FAILURE', 'DENIED'], required: true },
    request_id: { type: String, required: true },
    change_summary: { type: Schema.Types.Mixed, default: {} },
  },
  { collection: 'audit_events' }
);

auditEventSchema.index({ occurred_at: -1 });
auditEventSchema.index({ building_id: 1, occurred_at: -1 });

export const AuditEvent = mongoose.model<IAuditEvent>('AuditEvent', auditEventSchema);

export interface IReportJob {
  _id: Types.ObjectId;
  job_id: string;
  building_id: Types.ObjectId;
  requested_by: Types.ObjectId;
  report_type: 'DAILY' | 'WEEKLY' | 'MONTHLY' | 'COMPARISON' | 'FORECAST' | 'ANOMALY';
  format: 'CSV' | 'PDF';
  filters: Record<string, unknown>;
  status: 'PENDING' | 'COMPLETED' | 'FAILED';
  file_path: string | null;
  expires_at: Date;
  correlation_id: string;
  error_message: string | null;
  created_at: Date;
  updated_at: Date;
}

const reportJobSchema = new Schema<IReportJob>(
  {
    job_id: { type: String, required: true, unique: true },
    building_id: { type: Schema.Types.ObjectId, ref: 'Building', required: true },
    requested_by: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    report_type: {
      type: String,
      enum: ['DAILY', 'WEEKLY', 'MONTHLY', 'COMPARISON', 'FORECAST', 'ANOMALY'],
      required: true,
    },
    format: { type: String, enum: ['CSV', 'PDF'], required: true },
    filters: { type: Schema.Types.Mixed, required: true },
    status: {
      type: String,
      enum: ['PENDING', 'COMPLETED', 'FAILED'],
      default: 'PENDING',
      required: true,
    },
    file_path: { type: String, default: null },
    expires_at: { type: Date, required: true },
    correlation_id: { type: String, required: true },
    error_message: { type: String, default: null },
  },
  {
    collection: 'report_jobs',
    timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' },
  }
);

export const ReportJob = mongoose.model<IReportJob>('ReportJob', reportJobSchema);

export interface IJob {
  _id: Types.ObjectId;
  type: string;
  payload: Record<string, unknown>;
  status: 'QUEUED' | 'RUNNING' | 'COMPLETED' | 'FAILED';
  attempts: number;
  max_attempts: number;
  lease_until: Date | null;
  next_attempt_at: Date;
  last_error: string | null;
  created_at: Date;
  updated_at: Date;
}

const jobSchema = new Schema<IJob>(
  {
    type: { type: String, required: true },
    payload: { type: Schema.Types.Mixed, default: {} },
    status: {
      type: String,
      enum: ['QUEUED', 'RUNNING', 'COMPLETED', 'FAILED'],
      default: 'QUEUED',
      required: true,
    },
    attempts: { type: Number, default: 0, required: true },
    max_attempts: { type: Number, default: 3, required: true },
    lease_until: { type: Date, default: null },
    next_attempt_at: { type: Date, default: () => new Date(), required: true },
    last_error: { type: String, default: null },
  },
  {
    collection: 'jobs',
    timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' },
  }
);

jobSchema.index({ status: 1, next_attempt_at: 1 });

export const Job = mongoose.model<IJob>('Job', jobSchema);

