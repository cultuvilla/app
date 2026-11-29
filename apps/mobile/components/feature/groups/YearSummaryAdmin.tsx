import { useCallback, useMemo, useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import { buildYearSummaryExport } from '@cultuvilla/shared/export/recordsExport';
import { buildYearSummary, periodLabel } from '@cultuvilla/shared/models/organization';
import { watchCuotaPaymentsForYear, type CuotaPayment } from '@cultuvilla/shared/services/cuotaService';
import { watchEventIncomeForYear } from '@cultuvilla/shared/services/registrationService';
import type { EventIncome } from '@cultuvilla/shared/models/event/EventPricesModel';
import {
  recordLedgerEntry,
  reverseLedgerEntry,
  watchLedgerEntriesForYear,
  type LedgerEntry,
} from '@cultuvilla/shared/services/recordsService';
import { colors, iconSizes } from '@cultuvilla/shared/design-system';
import { formatDayKey } from '@cultuvilla/shared/utils';
import { Card, HStack, Pressable, Text, VStack } from '../../primitives';
import { Fab } from '../../primitives/Fab';
import { ScrollWithFab } from '../../layout/ScrollWithFab';
import { ExportButton } from '../ExportButton';
import { LedgerEntrySheet } from './LedgerEntrySheet';
import { ExpenseClaimsAdmin } from './ExpenseClaims';
import { LedgerCategoriesSheet } from './LedgerCategoriesSheet';
import { useWatch } from '../../../lib/hooks/useWatch';
import { useT } from '../../../lib/i18n';
import { showAlert, showConfirm } from '../../../lib/dialogs';
import { centsLabel, todayKey } from '../../../lib/orgs/cuota';

/**
 * The Registros' Cuentas door — the year's money for the asamblea: cuota income (from the cuota
 * ledger, net of anulaciones), other income and expenses the treasurer notes
 * from the floating button, the balance, and the export. A summary, not
 * bookkeeping. It scrolls itself, so the button stays on screen.
 */
export function YearSummaryAdmin({
  orgId,
  orgName,
  uid,
  testID,
}: {
  orgId: string;
  orgName: string;
  uid: string;
  /** The scrolling page's testID. */
  testID?: string;
}) {
  const { t } = useT();
  const thisYear = todayKey().slice(0, 4);
  const [year, setYear] = useState(thisYear);
  const [adding, setAdding] = useState(false);
  const [managing, setManaging] = useState(false);
  const cuota = useWatch<CuotaPayment[]>('groups:watchCuotaPaymentsForYear', `${orgId}|${year}`, (next, error) =>
    watchCuotaPaymentsForYear(orgId, year, next, error),
  );
  const ledger = useWatch<LedgerEntry[]>('groups:watchLedgerEntriesForYear', `${orgId}|${year}`, (next, error) =>
    watchLedgerEntriesForYear(orgId, year, next, error),
  );
  // The group's priced events this year: what was marked paid at each.
  const events = useWatch<EventIncome[]>('groups:watchEventIncomeForYear', `${orgId}|${year}`, (next, error) =>
    watchEventIncomeForYear(orgId, year, next, error),
  );
  const summary = useMemo(
    () =>
      buildYearSummary({
        year,
        cuotaPayments: cuota.data ?? [],
        ledgerEntries: ledger.data ?? [],
        eventIncome: events.data ?? [],
      }),
    [year, cuota.data, ledger.data, events.data],
  );
  const buildModel = useCallback(() => buildYearSummaryExport({ orgName, summary }), [orgName, summary]);

  const shiftYear = (by: number) => setYear((y) => String(Number(y) + by));
  const reverse = (entry: LedgerEntry) =>
    showConfirm(
      t('groups.records.year.confirmReverseTitle'),
      t('groups.records.year.confirmReverseBody', { amount: centsLabel(entry.amountCents) }),
      () => {
        reverseLedgerEntry(orgId, entry, uid).catch(() => showAlert(t('groups.records.error')));
      },
      { confirmText: t('groups.records.year.reverse'), cancelText: t('common.cancel') },
    );

  const canGoForward = year < thisYear;

  return (
    <ScrollWithFab
      testID={testID}
      fab={<Fab testID="ledger-add" label={t('groups.records.year.add')} onPress={() => setAdding(true)} />}
    >
    <VStack gap={2} testID="year-summary">
      <HStack align="center" justify="between" className="py-1">
        <HStack gap={4} align="center">
          <Pressable testID="year-prev" accessibilityRole="button" accessibilityLabel={t('groups.records.year.prev')} onPress={() => shiftYear(-1)}>
            <Ionicons name="chevron-back" size={iconSizes.md} color={colors.light.fg.accent} />
          </Pressable>
          <Text className="font-bold" testID="year-label">
            {year}
          </Text>
          <Pressable
            testID="year-next"
            accessibilityRole="button"
            accessibilityLabel={t('groups.records.year.next')}
            disabled={!canGoForward}
            onPress={() => shiftYear(1)}
            className={canGoForward ? '' : 'opacity-30'}
          >
            <Ionicons name="chevron-forward" size={iconSizes.md} color={colors.light.fg.accent} />
          </Pressable>
        </HStack>
        <ExportButton
          buildModel={buildModel}
          title={t('groups.records.year.exportTitle')}
          body={t('groups.records.year.exportBody', { year })}
          accessibilityLabel={t('groups.records.year.exportTitle')}
          testID="year-export"
          xlsxTestID="year-export-xlsx"
          csvTestID="year-export-csv"
          scope="yearSummaryExport"
        />
      </HStack>

      <ExpenseClaimsAdmin orgId={orgId} uid={uid} />

      {cuota.status === 'ready' && ledger.status === 'ready' ? (
        <>
          <Card testID="year-totals">
            <VStack gap={1}>
              <TotalLine label={t('groups.records.year.cuotas')} cents={summary.cuotaCents} />
              {summary.cuotaByPeriod.map((p) => (
                <Text key={p.periodKey} variant="caption" tone="muted">
                  {t('groups.records.year.cuotaPeriod', { period: periodLabel(p.periodKey), amount: centsLabel(p.cents) })}
                </Text>
              ))}
              {summary.events.length > 0 ? (
                <>
                  <TotalLine label={t('groups.records.year.events')} cents={summary.eventCents} testID="year-events" />
                  {summary.events.map((e) => (
                    <Text key={e.eventId} variant="caption" tone="muted" testID={`year-event-${e.eventId}`}>
                      {t('groups.records.year.eventLine', { title: e.title, amount: centsLabel(e.paidCents) })}
                      {e.unpaidCents > 0
                        ? ` · ${t('groups.records.year.eventUnpaid', { amount: centsLabel(e.unpaidCents) })}`
                        : ''}
                    </Text>
                  ))}
                </>
              ) : null}
              <TotalLine label={t('groups.records.year.otherIncome')} cents={summary.otherIncomeCents} />
              <TotalLine label={t('groups.records.year.income')} cents={summary.incomeCents} bold />
              <TotalLine label={t('groups.records.year.expenses')} cents={summary.expenseCents} bold />
              <TotalLine label={t('groups.records.year.balance')} cents={summary.balanceCents} bold testID="year-balance" />
            </VStack>
          </Card>

          <Text className="font-bold pt-1">{t('groups.records.year.entries')}</Text>
          <Pressable
            testID="ledger-categories-open"
            accessibilityRole="button"
            onPress={() => setManaging(true)}
            className="self-start py-1"
          >
            <Text variant="bodySm" className="text-accent font-medium">
              {t('groups.records.categories.open')}
            </Text>
          </Pressable>
          {summary.entries.length === 0 ? (
            <Text variant="bodySm" tone="muted">
              {t('groups.records.year.noEntries')}
            </Text>
          ) : (
            summary.entries.map(({ entry, reversed }) => (
              <HStack key={entry.id} gap={2} align="center" justify="between" className="py-1 border-b border-subtle" testID={`ledger-entry-${entry.id}`}>
                <VStack className="flex-1">
                  <Text className={reversed ? 'text-muted' : ''}>{entry.concept}</Text>
                  <Text variant="caption" tone="muted">
                    {[
                      formatDayKey(entry.on),
                      t(`groups.records.year.form.kind.${entry.kind}`),
                      entry.category ?? t('groups.records.year.noCategory'),
                      reversed ? t('groups.records.year.reversed') : null,
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </Text>
                </VStack>
                <Text tone={reversed ? 'muted' : entry.kind === 'expense' ? 'danger' : 'success'} className="font-bold">
                  {`${entry.kind === 'expense' ? '−' : '+'}${centsLabel(entry.amountCents)}`}
                </Text>
                {!reversed ? (
                  <Pressable testID={`ledger-reverse-${entry.id}`} accessibilityRole="button" onPress={() => reverse(entry)}>
                    <Text variant="bodySm" className="text-accent font-medium">
                      {t('groups.records.year.reverse')}
                    </Text>
                  </Pressable>
                ) : null}
              </HStack>
            ))
          )}
        </>
      ) : null}

      <LedgerEntrySheet
        visible={adding}
        orgId={orgId}
        uid={uid}
        onSave={async (values) => {
          await recordLedgerEntry(orgId, values, uid);
        }}
        onClose={() => setAdding(false)}
      />
      <LedgerCategoriesSheet visible={managing} orgId={orgId} uid={uid} onClose={() => setManaging(false)} />
    </VStack>
    </ScrollWithFab>
  );
}

function TotalLine({ label, cents, bold = false, testID }: { label: string; cents: number; bold?: boolean; testID?: string }) {
  return (
    <HStack justify="between" align="center" testID={testID}>
      <Text className={bold ? 'font-bold' : ''}>{label}</Text>
      <Text className={bold ? 'font-bold' : ''}>{centsLabel(cents)}</Text>
    </HStack>
  );
}
