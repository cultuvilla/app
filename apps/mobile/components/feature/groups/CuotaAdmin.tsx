import { useCallback, useMemo, useState } from 'react';
import { ScrollView, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { observability } from '@cultuvilla/shared';
import { buildCuotaExport } from '@cultuvilla/shared/export/cuotaExport';
import {
  computeCuotaStatuses,
  cuotaPriceFor,
  cuotaSigner,
  currentPeriodKey,
  periodDueDay,
  periodLabel,
  shiftPeriod,
  type SocioCuotaStatus,
} from '@cultuvilla/shared/models/organization';
import {
  recordCuotaPayment,
  reverseCuotaPayment,
  saveCuotaSettings,
  setCuotaAssignment,
  watchCuotaAssignments,
  watchCuotaPaymentChecks,
  watchCuotaPeriodPayments,
  watchCuotaPeriodReminders,
  watchCuotaSettings,
  type CuotaAssignment,
  type CuotaPayment,
  type CuotaPaymentCheck,
  type CuotaReminder,
  type CuotaSettings,
} from '@cultuvilla/shared/services/cuotaService';
import { watchOrgSocios, type Socio } from '@cultuvilla/shared/services/socioService';
import { colors, iconSizes } from '@cultuvilla/shared/design-system';
import { formatDayKey } from '@cultuvilla/shared/utils';
import { Button, HStack, Input, Pressable, Text, VStack } from '../../primitives';
import { CuotaCashDesk, type DeskSocio } from './CuotaCashDesk';
import { CuotaCollectorsSheet, CuotaCustodyCards } from './CuotaCustody';
import { CuotaSettingsSheet } from './CuotaSettingsSheet';
import { CuotaSocioSheet } from './CuotaSocioSheet';
import { OptionsSheet } from './OptionsSheet';
import { RecordPaymentSheet } from './RecordPaymentSheet';
import { CuotaAssignmentSheet } from './CuotaAssignmentSheet';
import { useWatch } from '../../../lib/hooks/useWatch';
import { useT } from '../../../lib/i18n';
import { showAlert, showConfirm } from '../../../lib/dialogs';
import { runExport, type ExportFormat } from '../../../lib/export/runExport';
import { centsLabel, todayKey } from '../../../lib/orgs/cuota';
import { useCuotaAgeTiers } from '../../../lib/orgs/useCuotaAgeTiers';
import {
  COLLECTION_FILTERS,
  inCollectionFilter,
  matchesSocio,
  summarizeCollection,
  type CollectionFilter,
} from '../../../lib/orgs/cuotaCollection';

const NO_ASSIGNMENTS: CuotaAssignment[] = [];

type Sheet =
  | { kind: 'settings' }
  | { kind: 'menu' }
  | { kind: 'desk' }
  | { kind: 'collectors' }
  | { kind: 'socio'; socio: Socio }
  | { kind: 'payment'; socio: Socio; status: SocioCuotaStatus; quick: boolean }
  | { kind: 'assign'; socio: Socio }
  | null;

/**
 * Where a socio stands this period, in words: paid, what they owe, what they
 * already paid of it, or why they owe nothing. Late, it starts with a red
 * «Vencida». The «Cobrar» button beside it is the action, so this line never reads
 * like one.
 */
function RowState({
  status: s,
  late,
  householdName,
}: {
  status: SocioCuotaStatus;
  late: boolean;
  householdName: string;
}) {
  const { t } = useT();
  if (s.basis === 'household') {
    return (
      <Text variant="bodySm" tone="muted">
        {t('groups.cuota.admin.row.household', { name: householdName })}
      </Text>
    );
  }
  if (s.basis === 'exempt') {
    return (
      <Text variant="bodySm" tone="muted">
        {t('groups.cuota.admin.row.exempt')}
      </Text>
    );
  }
  if (s.basis === 'paid') {
    return (
      <HStack gap={1} align="center">
        <Ionicons name="checkmark-circle" size={iconSizes.sm} color={colors.light.fg.success} />
        <Text variant="bodySm" tone="success" className="font-semibold">
          {t('groups.cuota.admin.row.paid', { amount: centsLabel(s.paidCents) })}
        </Text>
      </HStack>
    );
  }
  const owes = t('groups.cuota.admin.row.owes', { amount: centsLabel(Math.max(0, s.owedCents - s.paidCents)) });
  const head = s.paidCents > 0 ? `${t('groups.cuota.admin.row.paidPart', { amount: centsLabel(s.paidCents) })} · ${owes}` : owes;
  return (
    <Text variant="bodySm" tone="muted">
      {late ? (
        <Text variant="bodySm" tone="danger" className="font-bold">
          {`${t('groups.cuota.status.vencida')} · `}
        </Text>
      ) : null}
      {head}
    </Text>
  );
}

/**
 * The treasurer's collection list: collected vs total for the period, the
 * socios by chip and search, and "✓ Pagó" on each who owes, which asks only how
 * they paid. A row opens the socio's record (other amount, tier, payments and
 * "Anular"). Settings, export and reminders sit behind "⋯", and "Cobrar en la
 * mesa" opens the cash desk for the asamblea.
 */
export function CuotaAdmin({
  orgId,
  orgName,
  uid,
  adminUids,
}: {
  orgId: string;
  orgName: string;
  uid: string;
  adminUids: string[];
}) {
  const { t } = useT();
  const settings = useWatch<CuotaSettings | null>('groups:watchCuotaSettings', orgId, (next, error) =>
    watchCuotaSettings(orgId, next, error),
  );
  const cuota = settings.data ?? null;
  const socios = useWatch<Socio[]>('groups:watchOrgSocios', orgId, (next, error) => watchOrgSocios(orgId, next, error));
  const assignments = useWatch<CuotaAssignment[]>(
    'groups:watchCuotaAssignments',
    cuota ? orgId : null,
    cuota ? (next, error) => watchCuotaAssignments(orgId, next, error) : null,
  );
  const [chosenPeriod, setChosenPeriod] = useState<string | null>(null);
  const current = cuota ? currentPeriodKey(cuota.periodicity) : null;
  // A period picked under another periodicity no longer exists: fall back to today's.
  const periodKey = chosenPeriod && current && chosenPeriod.length === current.length ? chosenPeriod : current;
  const payments = useWatch<CuotaPayment[]>(
    'groups:watchCuotaPeriodPayments',
    periodKey ? `${orgId}|${periodKey}` : null,
    periodKey ? (next, error) => watchCuotaPeriodPayments(orgId, periodKey, next, error) : null,
  );
  const reminders = useWatch<CuotaReminder[]>(
    'groups:watchCuotaPeriodReminders',
    periodKey ? `${orgId}|${periodKey}` : null,
    periodKey ? (next, error) => watchCuotaPeriodReminders(orgId, periodKey, next, error) : null,
  );
  const checks = useWatch<CuotaPaymentCheck[]>(
    'groups:watchCuotaPaymentChecks',
    cuota ? `${orgId}|all` : null,
    cuota ? (next, error) => watchCuotaPaymentChecks(orgId, null, next, error) : null,
  );
  const checkedIds = useMemo(() => new Set((checks.data ?? []).map((c) => c.id)), [checks.data]);
  const [filter, setFilter] = useState<CollectionFilter>('pending');
  const [query, setQuery] = useState('');
  const [sheet, setSheet] = useState<Sheet>(null);

  const rows = useMemo(() => socios.data ?? [], [socios.data]);
  const assignmentById = useMemo(() => Object.fromEntries((assignments.data ?? []).map((a) => [a.id, a])), [assignments.data]);
  const age = useCuotaAgeTiers(orgId, cuota, periodKey, rows, assignments.data ?? NO_ASSIGNMENTS);
  const statuses = useMemo(() => {
    if (!cuota || !periodKey) return [];
    return computeCuotaStatuses({
      settings: cuota,
      periodKey,
      today: todayKey(),
      socios: rows,
      assignments: assignmentById,
      payments: payments.data ?? [],
      ageTierIds: age.ageTierIds,
    });
  }, [cuota, periodKey, rows, assignmentById, payments.data, age.ageTierIds]);
  const socioById = useMemo(() => new Map(rows.map((s) => [s.id, s])), [rows]);
  const signer = cuotaSigner(rows, adminUids, cuota?.configuredBy ?? uid);

  const buildModel = useCallback(() => {
    // The menu only shows with a cuota configured.
    if (!cuota || !periodKey) throw new Error('No cuota to export');
    return buildCuotaExport({
      orgName,
      periodKey,
      settings: cuota,
      statuses,
      socios: rows,
      assignments: assignmentById,
      payments: payments.data ?? [],
      checkedIds,
    });
  }, [orgName, periodKey, cuota, statuses, rows, assignmentById, payments.data, checkedIds]);

  // Held while the age bands resolve, so no socio flashes the wrong amount.
  if (settings.status !== 'ready' || socios.status !== 'ready' || age.status === 'loading') return null;
  const fail = () => showAlert(t('groups.cuota.error'));

  // First child of both branches below, so the save's own snapshot (which
  // switches to the configured branch before the write resolves) keeps this
  // modal mounted. Remounted, it re-presented over the old one and iOS never
  // dismissed it (e2e flow 13).
  const settingsSheet = (
    <CuotaSettingsSheet
      visible={sheet?.kind === 'settings'}
      settings={cuota}
      onSave={(values) => saveCuotaSettings(orgId, values, uid)}
      onClose={() => setSheet(null)}
    />
  );

  if (!cuota || !periodKey) {
    return (
      <>
        {settingsSheet}
        <VStack gap={2} testID="cuota-admin">
          <Text tone="muted" variant="bodySm">
            {t('groups.cuota.admin.notConfigured')}
          </Text>
          <HStack>
            <Button testID="cuota-configure" onPress={() => setSheet({ kind: 'settings' })}>
              {t('groups.cuota.admin.configure')}
            </Button>
          </HStack>
        </VStack>
      </>
    );
  }

  const summary = summarizeCollection(statuses);
  const progress = summary.totalCents > 0 ? Math.min(1, summary.collectedCents / summary.totalCents) : 0;
  const count = (f: CollectionFilter) => statuses.filter((s) => inCollectionFilter(s, f)).length;
  const nameOf = (id: string) => socioById.get(id)?.displayName ?? '';
  const shown = statuses
    .filter((s) => inCollectionFilter(s, filter))
    .filter((s) => matchesSocio(query, nameOf(s.socioId), socioById.get(s.socioId)?.socioNumber ?? null))
    .sort((a, b) => nameOf(a.socioId).localeCompare(nameOf(b.socioId)));
  const reminderBySocio = new Map((reminders.data ?? []).map((r) => [r.socioId, r]));
  const reversed = new Set((payments.data ?? []).filter((p) => p.kind === 'reversal').map((p) => p.reversesId));
  const canGoBack = periodKey > cuota.startPeriod;
  const statusById = new Map(statuses.map((s) => [s.socioId, s]));
  const changingNames = age.changedThisYear
    .map((id) => socioById.get(id)?.displayName ?? '')
    .filter((name) => name !== '')
    .sort((a, b) => a.localeCompare(b, 'es'));

  const detailOf = (s: SocioCuotaStatus) =>
    s.basis === 'household'
      ? t('groups.cuota.household', { name: socioById.get(s.householdOf ?? '')?.displayName ?? '—' })
      : s.basis === 'exempt'
        ? t('groups.cuota.exempt')
        : s.basis === 'paid' || s.paidCents === 0
          ? centsLabel(s.basis === 'paid' ? s.paidCents : s.owedCents)
          : t('groups.cuota.paidOf', { paid: centsLabel(s.paidCents), owed: centsLabel(s.owedCents) });

  const reverse = (p: CuotaPayment) =>
    showConfirm(
      t('groups.cuota.admin.confirmReverseTitle'),
      t('groups.cuota.admin.confirmReverseBody', { amount: centsLabel(p.amountCents) }),
      () => {
        reverseCuotaPayment(orgId, p, null, uid).catch(fail);
      },
      { confirmText: t('groups.cuota.admin.reverse'), cancelText: t('common.cancel') },
    );

  const exportAs = (format: ExportFormat) => {
    runExport(buildModel(), format).catch((error: unknown) => {
      observability.captureError(error, { scope: 'cuotaExport', format });
      showAlert(t('event.export.error'));
    });
  };

  const pickMenu = (key: string) => {
    setSheet(null);
    if (key === 'settings') setSheet({ kind: 'settings' });
    else if (key === 'collectors') setSheet({ kind: 'collectors' });
    else if (key === 'export-xlsx') exportAs('xlsx');
    else if (key === 'export-csv') exportAs('csv');
    else if (key === 'reminders') {
      saveCuotaSettings(orgId, { ...cuota, remindersEnabled: !cuota.remindersEnabled }, uid).catch(fail);
    }
  };

  const deskSocios: DeskSocio[] = statuses.flatMap((s) => {
    const socio = socioById.get(s.socioId);
    if (!socio || (s.basis !== 'unpaid' && s.basis !== 'paid')) return [];
    return [{ id: s.socioId, name: socio.displayName, socioNumber: socio.socioNumber, status: s }];
  });

  const socioSheet = sheet?.kind === 'socio' ? sheet : null;
  const socioSheetStatus = socioSheet ? statusById.get(socioSheet.socio.id) ?? null : null;

  return (
    <>
      {settingsSheet}
      <VStack gap={3} testID="cuota-admin">
        <HStack gap={2} align="center">
          <Pressable
            testID="cuota-period-prev"
            accessibilityRole="button"
            accessibilityLabel={t('groups.cuota.admin.prevPeriod')}
            disabled={!canGoBack}
            hitSlop={8}
            onPress={() => setChosenPeriod(shiftPeriod(periodKey, -1))}
            className={canGoBack ? '' : 'opacity-30'}
          >
            <Ionicons name="chevron-back" size={iconSizes.md} color={colors.light.fg.accent} />
          </Pressable>
          <Text variant="h3" className="font-bold" testID="cuota-period">
            {t('groups.cuota.periodTitle', { period: periodLabel(periodKey) })}
          </Text>
          <Pressable
            testID="cuota-period-next"
            accessibilityRole="button"
            accessibilityLabel={t('groups.cuota.admin.nextPeriod')}
            hitSlop={8}
            onPress={() => setChosenPeriod(shiftPeriod(periodKey, 1))}
          >
            <Ionicons name="chevron-forward" size={iconSizes.md} color={colors.light.fg.accent} />
          </Pressable>
          <View className="flex-1" />
          <Pressable
            testID="cuota-more"
            accessibilityRole="button"
            accessibilityLabel={t('groups.cuota.admin.more')}
            hitSlop={8}
            onPress={() => setSheet({ kind: 'menu' })}
          >
            <Ionicons name="ellipsis-horizontal" size={iconSizes.md} color={colors.light.fg.primary} />
          </Pressable>
        </HStack>

        <VStack gap={2} className="rounded-lg bg-surface-elevated border border-subtle p-4" testID="cuota-summary">
          <HStack gap={2} align="center" justify="between">
            <VStack className="flex-1">
              <Text variant="h1" className="font-bold" testID="cuota-collected">
                {centsLabel(summary.collectedCents)}
              </Text>
              <Text variant="bodySm" tone="muted">
                {t('groups.cuota.admin.ofTotal', { total: centsLabel(summary.totalCents) })}
              </Text>
            </VStack>
            <VStack className="items-end">
              <Text variant="h3" className="font-bold" testID="cuota-paid-count">
                {summary.paid}
              </Text>
              <Text variant="bodySm" tone="muted">
                {t('groups.cuota.admin.ofPaid', { count: summary.payers })}
              </Text>
            </VStack>
          </HStack>
          <View className="h-2 rounded-full bg-subtle overflow-hidden" testID="cuota-progress">
            <View className="h-full rounded-full bg-accent" style={{ width: `${Math.round(progress * 100)}%` }} />
          </View>
          <Text variant="caption" tone="muted">
            {t('groups.cuota.admin.summary', {
              amount: centsLabel(cuotaPriceFor(cuota, periodKey)),
              periodicity: t(`groups.cuota.periodicity.${cuota.periodicity}`),
              due: formatDayKey(periodDueDay(cuota, periodKey), 'dayMonth'),
            })}
          </Text>
        </VStack>

        {age.status === 'error' ? (
          <Text variant="caption" tone="muted" testID="cuota-age-error">
            {t('groups.cuota.admin.ageError')}
          </Text>
        ) : null}
        {changingNames.length > 0 ? (
          <Text variant="bodySm" tone="muted" testID="cuota-age-changes">
            {t('groups.cuota.admin.ageChanges', { year: periodKey.slice(0, 4), names: changingNames.join(', ') })}
          </Text>
        ) : null}
        <CuotaCustodyCards orgId={orgId} uid={uid} socios={rows} />

        <Button testID="cuota-desk-open" variant="secondary" fullWidth onPress={() => setSheet({ kind: 'desk' })}>
          {t('groups.cuota.desk.title')}
        </Button>

        <Input
          value={query}
          onChangeText={setQuery}
          placeholder={t('groups.cuota.admin.search')}
          autoCorrect={false}
          dense
          testID="cuota-search"
        />

        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerClassName="gap-2" testID="cuota-filter">
          {COLLECTION_FILTERS.map((f) => {
            const chosen = f === filter;
            return (
              <Pressable
                key={f}
                testID={`cuota-filter-${f}`}
                accessibilityRole="button"
                accessibilityState={{ selected: chosen }}
                onPress={() => setFilter(f)}
                className={`px-3 py-1.5 rounded-full border ${chosen ? 'bg-accent border-accent' : 'bg-surface border-subtle'}`}
              >
                <Text variant="bodySm" tone={chosen ? 'onAccent' : 'primary'} className={chosen ? 'font-bold' : ''}>
                  {t(`groups.cuota.admin.filters.${f}`, { count: count(f) })}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>

        {shown.length === 0 ? (
          <Text tone="muted" variant="bodySm" className="py-4 text-center" testID="cuota-empty">
            {t('groups.cuota.admin.empty')}
          </Text>
        ) : (
          <VStack className="rounded-lg bg-surface-elevated border border-subtle">
            {shown.map((s, i) => {
              const socio = socioById.get(s.socioId);
              if (!socio) return null;
              const partial = s.basis === 'unpaid' && s.paidCents > 0;
              const left = Math.max(0, s.owedCents - s.paidCents);
              const late = s.basis === 'unpaid' && s.status === 'vencida';
              return (
                <Pressable
                  key={s.socioId}
                  testID={`cuota-row-${s.socioId}`}
                  accessibilityRole="button"
                  onPress={() => setSheet({ kind: 'socio', socio })}
                  className={`px-3 py-2 ${i > 0 ? 'border-t border-subtle' : ''}`}
                >
                  <HStack gap={2} align="center">
                    <Text variant="bodySm" tone="muted" className="w-8 text-right">
                      {socio.socioNumber ?? ''}
                    </Text>
                    <VStack gap={0} className="flex-1">
                      <Text className={socio.bajaAt ? 'text-muted' : ''}>{socio.displayName}</Text>
                      <RowState status={s} late={late} householdName={socioById.get(s.householdOf ?? '')?.displayName ?? '—'} />
                    </VStack>
                    {s.basis === 'unpaid' ? (
                      <Pressable
                        testID={`cuota-record-${s.socioId}`}
                        accessibilityRole="button"
                        hitSlop={6}
                        onPress={() => setSheet({ kind: 'payment', socio, status: s, quick: true })}
                        className={`rounded-full px-3 py-1.5 border border-accent ${partial ? '' : 'bg-accent'}`}
                      >
                        <Text variant="bodySm" tone={partial ? 'accent' : 'onAccent'} className="font-bold">
                          {partial ? t('groups.cuota.admin.chargeRest', { amount: centsLabel(left) }) : t('groups.cuota.admin.charge')}
                        </Text>
                      </Pressable>
                    ) : null}
                  </HStack>
                </Pressable>
              );
            })}
          </VStack>
        )}

        <OptionsSheet
          visible={sheet?.kind === 'menu'}
          title={t('groups.cuota.title')}
          testID="cuota-menu"
          options={[
            { key: 'settings', label: t('groups.cuota.admin.menu.settings') },
            { key: 'collectors', label: t('groups.cuota.admin.menu.collectors') },
            { key: 'export-xlsx', label: t('groups.cuota.admin.menu.exportXlsx') },
            { key: 'export-csv', label: t('groups.cuota.admin.menu.exportCsv') },
            {
              key: 'reminders',
              label: t(cuota.remindersEnabled ? 'groups.cuota.admin.menu.remindersOff' : 'groups.cuota.admin.menu.remindersOn'),
              description: cuota.remindersEnabled ? t('groups.cuota.admin.remindersOn', { name: signer?.name ?? orgName }) : undefined,
            },
          ]}
          onPick={pickMenu}
          onClose={() => setSheet(null)}
        />
        <CuotaSocioSheet
          visible={socioSheet !== null}
          name={socioSheet?.socio.displayName ?? ''}
          status={socioSheetStatus}
          detail={socioSheetStatus ? detailOf(socioSheetStatus) : ''}
          reminderSentAt={socioSheet ? reminderBySocio.get(socioSheet.socio.id)?.sentAt ?? null : null}
          entries={
            socioSheet
              ? (payments.data ?? [])
                  .filter((p) => p.socioId === socioSheet.socio.id)
                  .sort((a, b) => a.recordedAt.getTime() - b.recordedAt.getTime())
              : []
          }
          reversed={reversed}
          orgId={orgId}
          checked={checkedIds}
          memberName={(memberUid) => rows.find((r) => r.kind === 'member' && r.uid === memberUid)?.displayName ?? '—'}
          onRecord={() => {
            if (socioSheet && socioSheetStatus) setSheet({ kind: 'payment', socio: socioSheet.socio, status: socioSheetStatus, quick: false });
          }}
          onAssign={() => {
            if (socioSheet) setSheet({ kind: 'assign', socio: socioSheet.socio });
          }}
          onReverse={reverse}
          onClose={() => setSheet(null)}
        />
        <CuotaCashDesk
          visible={sheet?.kind === 'desk'}
          socios={deskSocios}
          onRecord={async (socioId, amountCents, method) => {
            // Cash taken at the desk is in this admin's hands until it is ingresado.
            await recordCuotaPayment(orgId, { socioId, periodKey, amountCents, method, paidOn: todayKey(), note: '' }, uid, { holdsCash: true });
          }}
          onClose={() => setSheet(null)}
        />
        <CuotaCollectorsSheet
          visible={sheet?.kind === 'collectors'}
          orgId={orgId}
          uid={uid}
          socios={rows}
          adminUids={adminUids}
          onClose={() => setSheet(null)}
        />
        <RecordPaymentSheet
          visible={sheet?.kind === 'payment'}
          socioName={sheet?.kind === 'payment' ? sheet.socio.displayName : ''}
          suggestedCents={sheet?.kind === 'payment' ? Math.max(0, sheet.status.owedCents - sheet.status.paidCents) : 0}
          quick={sheet?.kind === 'payment' && sheet.quick}
          onSave={async (values) => {
            if (sheet?.kind !== 'payment') return;
            await recordCuotaPayment(orgId, { socioId: sheet.socio.id, periodKey, ...values }, uid);
          }}
          onClose={() => setSheet(null)}
        />
        <CuotaAssignmentSheet
          visible={sheet?.kind === 'assign'}
          socioName={sheet?.kind === 'assign' ? sheet.socio.displayName : ''}
          settings={cuota}
          periodKey={periodKey}
          assignment={sheet?.kind === 'assign' ? assignmentById[sheet.socio.id] : undefined}
          onSave={async (values) => {
            if (sheet?.kind !== 'assign') return;
            await setCuotaAssignment(orgId, sheet.socio.id, values, uid);
          }}
          onClose={() => setSheet(null)}
        />
      </VStack>
    </>
  );
}
