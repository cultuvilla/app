import { useMemo, useState } from 'react';
import { cashByHolder, isActiveSocio } from '@cultuvilla/shared/models/organization';
import {
  collectCuotaPayment,
  watchCuotaHeldPayments,
  watchCuotaPaymentChecks,
  watchCuotaReversals,
  watchMyCuotaCollector,
  type CuotaCollector,
  type CuotaPayment,
  type CuotaPaymentCheck,
} from '@cultuvilla/shared/services/cuotaService';
import { watchOrgSocios, type Socio } from '@cultuvilla/shared/services/socioService';
import { Button, Text, VStack } from '../../primitives';
import { CuotaCashDesk, type DeskSocio } from './CuotaCashDesk';
import { useWatch } from '../../../lib/hooks/useWatch';
import { useT } from '../../../lib/i18n';
import { centsLabel, todayKey } from '../../../lib/orgs/cuota';
import { useOrgCuotaStatuses } from '../../../lib/orgs/useOrgCuotaStatuses';

const CASH_ONLY = ['efectivo'] as const;

/**
 * "He cobrado", for an integrante the junta lets collect cash: the cash desk
 * (efectivo only) and what they hold until the junta marks it ingresado.
 * Renders nothing for everyone else — the junta collects from Cobros.
 */
export function CuotaCollectorCard({ orgId, uid }: { orgId: string; uid: string }) {
  const mine = useWatch<CuotaCollector | null>('groups:watchMyCuotaCollector', `${orgId}|${uid}`, (next, error) =>
    watchMyCuotaCollector(orgId, uid, next, error),
  );
  if (!mine.data) return null;
  return <CollectorDesk orgId={orgId} uid={uid} />;
}

function CollectorDesk({ orgId, uid }: { orgId: string; uid: string }) {
  const { t } = useT();
  const [open, setOpen] = useState(false);
  const socios = useWatch<Socio[]>('groups:watchOrgSocios', orgId, (next, error) => watchOrgSocios(orgId, next, error));
  const rows = useMemo(() => (socios.data ?? []).filter(isActiveSocio), [socios.data]);
  const { periodKey, statuses } = useOrgCuotaStatuses(orgId, rows, true);
  const held = useWatch<CuotaPayment[]>('groups:watchCuotaHeldPayments', `${orgId}|${uid}`, (next, error) =>
    watchCuotaHeldPayments(orgId, uid, next, error),
  );
  const checks = useWatch<CuotaPaymentCheck[]>('groups:watchCuotaPaymentChecks', `${orgId}|${uid}`, (next, error) =>
    watchCuotaPaymentChecks(orgId, uid, next, error),
  );

  const reversals = useWatch<CuotaPayment[]>('groups:watchCuotaReversals', orgId, (next, error) =>
    watchCuotaReversals(orgId, next, error),
  );
  const holding = useMemo(() => {
    const reversed = new Set((reversals.data ?? []).flatMap((r) => (r.reversesId ? [r.reversesId] : [])));
    const checked = new Set((checks.data ?? []).map((c) => c.id));
    return cashByHolder(held.data ?? [], reversed, checked)[0]?.cents ?? 0;
  }, [held.data, checks.data, reversals.data]);

  const deskSocios: DeskSocio[] = rows.flatMap((socio) => {
    const s = statuses.get(socio.id);
    if (!s || (s.basis !== 'unpaid' && s.basis !== 'paid')) return [];
    return [{ id: socio.id, name: socio.displayName, socioNumber: socio.socioNumber, status: s }];
  });

  return (
    <VStack gap={2} className="rounded-lg bg-surface-elevated border border-subtle p-4" testID="cuota-collector">
      <Text className="font-bold">{t('groups.cuota.collector.title')}</Text>
      <Text variant="bodySm" tone={holding > 0 ? 'primary' : 'muted'} testID="cuota-collector-holding">
        {holding > 0 ? t('groups.cuota.collector.holding', { amount: centsLabel(holding) }) : t('groups.cuota.collector.nothing')}
      </Text>
      <Text variant="caption" tone="muted">
        {t('groups.cuota.collector.hint')}
      </Text>
      {periodKey ? (
        <Button variant="secondary" fullWidth testID="cuota-collector-open" onPress={() => setOpen(true)}>
          {t('groups.cuota.collector.open')}
        </Button>
      ) : null}
      {periodKey ? (
        <CuotaCashDesk
          visible={open}
          socios={deskSocios}
          methods={CASH_ONLY}
          onRecord={async (socioId, amountCents) => {
            await collectCuotaPayment(orgId, { socioId, periodKey, amountCents, paidOn: todayKey(), note: '' }, uid);
          }}
          onClose={() => setOpen(false)}
        />
      ) : null}
    </VStack>
  );
}
