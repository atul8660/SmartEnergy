import { Types } from 'mongoose';
import { AuditEvent } from '../models/Operations.js';
import { generateShortId } from './crypto.js';
import { redactSecrets } from './sanitize.js';

export interface AuditInput {
  actorType: 'USER' | 'DEVICE' | 'SYSTEM';
  actorId: string;
  buildingId?: Types.ObjectId | string | null;
  action: string;
  resourceType: string;
  resourceId: string;
  outcome: 'SUCCESS' | 'FAILURE' | 'DENIED';
  requestId: string;
  changeSummary?: Record<string, unknown>;
}

export async function recordAuditEvent(input: AuditInput): Promise<void> {
  try {
    await AuditEvent.create({
      event_id: generateShortId('evt'),
      occurred_at: new Date(),
      actor_type: input.actorType,
      actor_id: input.actorId,
      building_id: input.buildingId ? new Types.ObjectId(String(input.buildingId)) : null,
      action: input.action,
      resource_type: input.resourceType,
      resource_id: input.resourceId,
      outcome: input.outcome,
      request_id: input.requestId,
      change_summary: redactSecrets(input.changeSummary ?? {}) as Record<string, unknown>,
    });
  } catch (err) {
    // Audit failure must never leak secrets in logs
    console.error('Audit write error', {
      requestId: input.requestId,
      action: input.action,
      message: err instanceof Error ? err.message : 'Unknown error',
    });
  }
}

