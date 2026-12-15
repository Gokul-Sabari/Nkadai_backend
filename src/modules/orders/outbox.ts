import { randomBytes } from 'node:crypto';
import { getDb } from '../../db.js';
import { config } from '../../platform/config.js';
import { AppError, retryTransaction } from '../../platform/errors.js';
import { erpReceipt } from './contracts.js';
import { boundedJson } from '../../platform/response.js';

export async function processOneTask() {
  if (!config.ERP_GATEWAY_URL || !config.ERP_GATEWAY_TOKEN || new URL(config.ERP_GATEWAY_URL).protocol !== 'https:') {
    throw new AppError(503, 'ERP_NOT_CONFIGURED', 'Configure an HTTPS ERP gateway before starting workers');
  }
  const db = getDb();
  const now = new Date();
  const eligible = { kind: 'ERP_ORDER', OR: [
    { state: 'PENDING', availableAt: { lte: now } },
    { state: 'PROCESSING', leaseExpiresAt: { lt: now } },
  ] };
  const task = await db.outboxTask.findFirst({ where: eligible, orderBy: [{ availableAt: 'asc' }, { id: 'asc' }] });
  if (!task) return false;
  if (task.attempts >= 8) {
    await db.outboxTask.updateMany({ where: { id: task.id, attempts: task.attempts, ...eligible }, data: { state: 'DEAD', leaseToken: null, leaseExpiresAt: null, lastErrorCode: 'ATTEMPTS_EXHAUSTED' } });
    return true;
  }
  const leaseToken = randomBytes(24).toString('hex');
  const claimed = await db.outboxTask.updateMany({ where: { id: task.id, attempts: task.attempts, ...eligible }, data: {
    state: 'PROCESSING', leaseToken, leaseExpiresAt: new Date(Date.now() + 60000), attempts: { increment: 1 },
  } });
  if (!claimed.count) return true;
  try {
    // Gateway must permanently deduplicate order IDs. This is at-least-once
    // delivery: a timeout/crash after ERP commit necessarily replays this key.
    const response = await fetch(config.ERP_GATEWAY_URL, { method: 'POST', headers: {
      'Content-Type': 'application/json', Authorization: `Bearer ${config.ERP_GATEWAY_TOKEN}`, 'Idempotency-Key': task.aggregateId,
    }, body: task.payloadJson, signal: AbortSignal.timeout(10000), redirect: 'error' });
    if (!response.ok) { await response.body?.cancel(); throw new AppError(503, `ERP_HTTP_${response.status}`, 'ERP did not acknowledge placement'); }
    const receipt = erpReceipt.parse(await boundedJson(response));
    await retryTransaction(() => db.$transaction(async tx => {
      const owned = await tx.outboxTask.updateMany({ where: { id: task.id, state: 'PROCESSING', leaseToken, leaseExpiresAt: { gt: new Date() } },
        data: { state: 'COMPLETED', completedAt: new Date(), leaseToken: null, leaseExpiresAt: null, lastErrorCode: null } });
      if (!owned.count) throw new AppError(409, 'LEASE_LOST', 'Worker lease expired');
      const order = await tx.order.findUniqueOrThrow({ where: { id: task.aggregateId }, include: { items: { include: { components: true } } } });
      const expected = order.items.flatMap(item => item.comboId
        ? item.components.map(component => `${item.id}:${component.id}`) : [`${item.id}:null`]);
      const actual = receipt.lines.map(line => `${line.orderItemId}:${line.componentId}`);
      if (actual.length !== expected.length || new Set(actual).size !== actual.length ||
        expected.some(key => !actual.includes(key)) || new Set(receipt.lines.map(line => line.legacySNo)).size !== receipt.lines.length) {
        throw new AppError(502, 'ERP_MAPPING_INVALID', 'ERP must return one distinct stock row per purchased product/component');
      }
      if (order.status !== 'ERP_PENDING') throw new AppError(409, 'ORDER_STATE_INVALID', 'Order is not pending ERP placement');
      await tx.orderErpLink.create({ data: { orderId: order.id, storefrontId: order.storefrontId,
        legacyPreOrderId: BigInt(receipt.legacyPreOrderId), lines: { create: receipt.lines.map(line => ({
          storefrontId: order.storefrontId, orderItemId: line.orderItemId, componentId: line.componentId, legacySNo: line.legacySNo,
        })) } } });
      await tx.order.update({ where: { id: order.id }, data: { status: 'PLACED' } });
    }));
  } catch (error) {
    const exhausted = task.attempts + 1 >= 8;
    const code = error instanceof AppError ? error.code : 'ERP_DELIVERY_OR_RECEIPT_FAILED';
    await db.outboxTask.updateMany({ where: { id: task.id, leaseToken, state: 'PROCESSING' }, data: {
      state: exhausted ? 'DEAD' : 'PENDING', leaseToken: null, leaseExpiresAt: null, lastErrorCode: code.slice(0, 60),
      availableAt: new Date(Date.now() + Math.min(300000, 1000 * 2 ** task.attempts) + Math.floor(Math.random() * 1000)),
    } });
  }
  return true;
}
