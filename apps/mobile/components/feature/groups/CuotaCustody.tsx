import { useMemo, useState } from 'react';
import { Linking, ScrollView } from 'react-native';
import { cashByHolder, isActiveSocio, periodLabel, reportsToCheck } from '@cultuvilla/shared/models/organization';
import {
  checkCuotaPayments,
  setCuotaCollector,
  uncheckCuotaPayment,
  watchCuotaCollectors,
  watchCuotaHeldPayments,
  watchCuotaPaymentChecks,
  watchCuotaReportedPayments,
  watchCuotaReversals,
  watchReceipt,
  type CuotaCollector,
  type CuotaPayment,
  type CuotaPaymentCheck,
  type Receipt,
} from '@cultuvilla/shared/services/cuotaService';
import type { Socio } from '@cultuvilla/shared/services/socioService';
import { formatDayKey } from '@cultuvilla/shared/utils';
import { BottomSheet, Button, HStack, Pressable, Text, Toggle, VStack } from '../../primitives';
import { useWatch } from '../../../lib/hooks/useWatch';
import { useT } from '../../../lib/i18n';
import { showAlert, showConfirm } from '../../../lib/dialogs';
import { centsLabel } from '../../../lib/orgs/cuota';

type Open = { kind: 'reports' } | { kind: 'cash'; holderUid: string } | null;

/** "Ver justificante" on an entry that has one: opens the private receipt's URL. */
export function ReceiptLink({ orgId, paymentId }: { orgId: string; paymentId: string }) {
  const { t } = useT();
  const receipt = useWatch<Receipt | null>('groups:watchReceipt', `${orgId}|${paymentId}`, (next, error) =>
    watchReceipt(orgId, paymentId, next, error),
  );
  const url = receipt.data?.url;
  if (!url) return null;
  return (
    <Pressable
      testID={`cuota-receipt-${paymentId}`}
      accessibilityRole="link"
      hitSlop={8}
      onPress={() => {
        Linking.openURL(url).catch(() => showAlert(t('groups.cuota.error')));
      }}
    >
      <Text variant="bodySm" tone="accent" className="font-medium">
        {t('groups.cuota.receipt')}
      </Text>
    </Pressable>
  );
}

/**
 * The junta's two open questions about money it did not collect itself:
 * payments socios reported ("He pagado"), to check against the bank, and cash
 * someone holds, until it is ingresado. Each is a card that opens its list;
 * both hide while empty.
 */
export function CuotaCustodyCards({ orgId, uid, socios }: { orgId: string; uid: string; socios: readonly Socio[] }) {
  const { t } = useT();
  const [open, setOpen] = useState<Open>(null);
  const reported = useWatch<CuotaPayment[]>('groups:watchCuotaReportedPayments', orgId, (next, error) =>
    watchCuotaReportedPayments(orgId, next, error),
  );
  const held = useWatch<CuotaPayment[]>('groups:watchCuotaHeldPayments', `${orgId}|all`, (next, error) =>
    watchCuotaHeldPayments(orgId, null, next, error),
  );
  const reversals = useWatch<CuotaPayment[]>('groups:watchCuotaReversals', orgId, (next, error) =>
    watchCuotaReversals(orgId, next, error),
  );
  const checks = useWatch<CuotaPaymentCheck[]>('groups:watchCuotaPaymentChecks', `${orgId}|all`, (next, error) =>
    watchCuotaPaymentChecks(orgId, null, next, error),
  );

  const { toCheck, holdings } = useMemo(() => {
    const reversed = new Set((reversals.data ?? []).flatMap((r) => (r.reversesId ? [r.reversesId] : [])));
    const checked = new Set((checks.data ?? []).map((c) => c.id));
    return {
      toCheck: reportsToCheck(reported.data ?? [], reversed, checked),
      holdings: cashByHolder(held.data ?? [], reversed, checked),
    };
  }, [reported.data, held.data, reversals.data, checks.data]);

  const socioName = (socioId: string) => socios.find((s) => s.id === socioId)?.displayName ?? '—';
  const memberName = (memberUid: string) => socios.find((s) => s.kind === 'member' && s.uid === memberUid)?.displayName ?? '—';
  const fail = () => showAlert(t('groups.cuota.error'));
  const line = (p: CuotaPayment) =>
    [socioName(p.socioId), periodLabel(p.periodKey), centsLabel(p.amountCents), t(`groups.cuota.methods.${p.method}`), formatDayKey(p.paidOn)].join(
      ' · ',
    );

  const holding = open?.kind === 'cash' ? holdings.find((h) => h.holderUid === open.holderUid) ?? null : null;
  const deposit = () => {
    if (!holding) return;
    const name = memberName(holding.holderUid);
    showConfirm(
      t('groups.cuota.admin.cash.confirmTitle'),
      t('groups.cuota.admin.cash.confirmBody', { name, amount: centsLabel(holding.cents) }),
      () => {
        checkCuotaPayments(orgId, holding.payments, uid)
          .then(() => setOpen(null))
          .catch(fail);
      },
      { confirmText: t('groups.cuota.admin.cash.markDeposited'), cancelText: t('common.cancel') },
    );
  };

  if (toCheck.length === 0 && holdings.length === 0 && open === null) return null;

  return (
    <VStack gap={2}>
      {toCheck.length > 0 ? (
        <Pressable
          testID="cuota-to-check"
          accessibilityRole="button"
          onPress={() => setOpen({ kind: 'reports' })}
          className="rounded-lg bg-surface-elevated border border-subtle p-3"
        >
          <Text className="font-bold">{t('groups.cuota.admin.toCheck.title')}</Text>
          <Text variant="bodySm" tone="muted">
            {t('groups.cuota.admin.toCheck.count', { count: toCheck.length })}
          </Text>
        </Pressable>
      ) : null}
      {holdings.length > 0 ? (
        <VStack className="rounded-lg bg-surface-elevated border border-subtle p-3" testID="cuota-cash">
          <Text className="font-bold">{t('groups.cuota.admin.cash.title')}</Text>
          {holdings.map((h) => (
            <Pressable
              key={h.holderUid}
              testID={`cuota-cash-${h.holderUid}`}
              accessibilityRole="button"
              onPress={() => setOpen({ kind: 'cash', holderUid: h.holderUid })}
              className="py-1.5"
            >
              <HStack justify="between">
                <Text variant="bodySm">{memberName(h.holderUid)}</Text>
                <Text variant="bodySm" className="font-bold">
                  {centsLabel(h.cents)}
                </Text>
              </HStack>
            </Pressable>
          ))}
        </VStack>
      ) : null}

      <BottomSheet
        visible={open?.kind === 'reports'}
        onClose={() => setOpen(null)}
        title={t('groups.cuota.admin.toCheck.title')}
        closeLabel={t('common.close')}
        testID="cuota-to-check-sheet"
      >
        <ScrollView style={{ flexShrink: 1 }}>
          <VStack gap={3} className="px-5 pb-4">
            <Text variant="bodySm" tone="muted">
              {t('groups.cuota.admin.toCheck.hint')}
            </Text>
            {toCheck.map((p) => (
              <VStack key={p.id} gap={1} className="border-t border-subtle pt-2" testID={`cuota-to-check-${p.id}`}>
                <Text variant="bodySm">{line(p)}</Text>
                {p.note ? (
                  <Text variant="caption" tone="muted">
                    {p.note}
                  </Text>
                ) : null}
                <HStack gap={4} align="center">
                  <Button
                    variant="secondary"
                    testID={`cuota-check-${p.id}`}
                    onPress={() => {
                      checkCuotaPayments(orgId, [p], uid).catch(fail);
                    }}
                  >
                    {t('groups.cuota.admin.toCheck.mark')}
                  </Button>
                  {p.hasReceipt ? <ReceiptLink orgId={orgId} paymentId={p.id} /> : null}
                </HStack>
              </VStack>
            ))}
          </VStack>
        </ScrollView>
      </BottomSheet>

      <BottomSheet
        visible={open?.kind === 'cash'}
        onClose={() => setOpen(null)}
        title={holding ? `${memberName(holding.holderUid)} · ${centsLabel(holding.cents)}` : t('groups.cuota.admin.cash.title')}
        closeLabel={t('common.close')}
        testID="cuota-cash-sheet"
        footer={
          holding ? (
            <VStack className="px-5 pt-3">
              <Button fullWidth testID="cuota-cash-deposit" onPress={deposit}>
                {t('groups.cuota.admin.cash.markDeposited')}
              </Button>
            </VStack>
          ) : undefined
        }
      >
        <ScrollView style={{ flexShrink: 1 }}>
          <VStack gap={1} className="px-5 pb-4">
            {(holding?.payments ?? []).map((p) => (
              <Text key={p.id} variant="bodySm" testID={`cuota-cash-entry-${p.id}`}>
                {line(p)}
              </Text>
            ))}
          </VStack>
        </ScrollView>
      </BottomSheet>
    </VStack>
  );
}

/** One entry's tick, with "Deshacer" — shown on the socio's record. */
export function CheckedMark({ orgId, payment, checked }: { orgId: string; payment: CuotaPayment; checked: boolean }) {
  const { t } = useT();
  if (!checked) return null;
  return (
    <HStack gap={2} align="center">
      <Text variant="caption" tone="success">
        {t(payment.heldBy ? 'groups.cuota.deposited' : 'groups.cuota.checked')}
      </Text>
      <Pressable
        testID={`cuota-uncheck-${payment.id}`}
        accessibilityRole="button"
        hitSlop={8}
        onPress={() => {
          uncheckCuotaPayment(orgId, payment.id).catch(() => showAlert(t('groups.cuota.error')));
        }}
      >
        <Text variant="caption" tone="accent">
          {t('groups.cuota.admin.cash.undo')}
        </Text>
      </Pressable>
    </HStack>
  );
}

/**
 * "Quién puede cobrar": the integrantes outside the junta, each with a switch.
 * The junta always may; cash already collected stays in its holder's hands
 * when the switch goes off.
 */
export function CuotaCollectorsSheet({
  visible,
  orgId,
  uid,
  socios,
  adminUids,
  onClose,
}: {
  visible: boolean;
  orgId: string;
  uid: string;
  socios: readonly Socio[];
  adminUids: readonly string[];
  onClose: () => void;
}) {
  const { t } = useT();
  const collectors = useWatch<CuotaCollector[]>('groups:watchCuotaCollectors', visible ? orgId : null, visible ? (next, error) => watchCuotaCollectors(orgId, next, error) : null);
  const enabled = new Set((collectors.data ?? []).map((c) => c.id));
  const people = socios
    .filter((s) => s.kind === 'member' && s.uid && isActiveSocio(s) && !adminUids.includes(s.uid))
    .sort((a, b) => a.displayName.localeCompare(b.displayName));

  return (
    <BottomSheet visible={visible} onClose={onClose} title={t('groups.cuota.collectors.title')} closeLabel={t('common.close')} testID="cuota-collectors-sheet">
      <ScrollView style={{ flexShrink: 1 }}>
        <VStack gap={3} className="px-5 pb-4">
          <Text variant="bodySm" tone="muted">
            {t('groups.cuota.collectors.hint')}
          </Text>
          {people.length === 0 ? (
            <Text variant="bodySm" tone="muted" testID="cuota-collectors-empty">
              {t('groups.cuota.collectors.empty')}
            </Text>
          ) : (
            people.map((s) => {
              const memberUid = s.uid ?? '';
              return (
                <Toggle
                  key={s.id}
                  label={s.displayName}
                  testID={`cuota-collector-${memberUid}`}
                  value={enabled.has(memberUid)}
                  onValueChange={(next) => {
                    setCuotaCollector(orgId, memberUid, next, uid).catch(() => showAlert(t('groups.cuota.error')));
                  }}
                />
              );
            })
          )}
        </VStack>
      </ScrollView>
    </BottomSheet>
  );
}
