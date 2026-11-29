import { useEffect, useMemo, useState } from 'react';
import { ScrollView } from 'react-native';
import { owedByClaimant, parseEuroCents, type ExpenseClaimStatus } from '@cultuvilla/shared/models/organization';
import {
  approveExpenseClaim,
  markExpenseClaimRepaid,
  rejectExpenseClaim,
  submitExpenseClaim,
  watchExpenseClaims,
  watchMyExpenseClaims,
  type ExpenseClaim,
} from '@cultuvilla/shared/services/expenseClaimService';
import type { UploadableImage } from '@cultuvilla/shared/services/imageService';
import { watchOrgSocios, type Socio } from '@cultuvilla/shared/services/socioService';
import { formatDayKey } from '@cultuvilla/shared/utils';
import { BottomSheet, Button, DateField, HStack, ImagePickerField, Input, Pressable, Text, VStack } from '../../primitives';
import { ReceiptLink } from './CuotaCustody';
import { useWatch } from '../../../lib/hooks/useWatch';
import { useT } from '../../../lib/i18n';
import { showAlert, showConfirm } from '../../../lib/dialogs';
import { pickImageAsBlob } from '../../../lib/images';
import { centsLabel, dayKeyOfPickedDate, pickedDateOfDayKey, todayKey } from '../../../lib/orgs/cuota';

const STATUS_TONE: Record<ExpenseClaimStatus, 'muted' | 'success' | 'danger' | 'primary'> = {
  pending: 'muted',
  approved: 'primary',
  repaid: 'success',
  rejected: 'danger',
};

const newestFirst = (a: ExpenseClaim, b: ExpenseClaim) => b.createdAt.getTime() - a.createdAt.getTime();

/** "Gasto adelantado": what the member bought for the group, with an optional ticket photo. */
function ExpenseClaimSheet({
  visible,
  onSave,
  onClose,
}: {
  visible: boolean;
  onSave: (values: { amountCents: number; concept: string; on: string; receipt: UploadableImage | null }) => Promise<void>;
  onClose: () => void;
}) {
  const { t } = useT();
  const [amount, setAmount] = useState('');
  const [concept, setConcept] = useState('');
  const [on, setOn] = useState(todayKey());
  const [receipt, setReceipt] = useState<UploadableImage | null>(null);
  const [error, setError] = useState<string | undefined>();
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (visible) {
      setAmount('');
      setConcept('');
      setOn(todayKey());
      setReceipt(null);
      setError(undefined);
    }
  }, [visible]);

  const save = () => {
    const cents = parseEuroCents(amount);
    if (cents === null || cents === 0) {
      setError(t('groups.cuota.settings.amountInvalid'));
      return;
    }
    if (!concept.trim()) return;
    setSaving(true);
    onSave({ amountCents: cents, concept, on, receipt })
      .then(onClose)
      .catch(() => showAlert(t('groups.records.error')))
      .finally(() => setSaving(false));
  };

  return (
    <BottomSheet
      visible={visible}
      onClose={onClose}
      title={t('groups.expenses.title')}
      closeLabel={t('common.close')}
      testID="expense-sheet"
      footer={
        <VStack className="px-5 pt-3">
          <Button onPress={save} loading={saving} disabled={!concept.trim()} fullWidth testID="expense-save">
            {t('groups.expenses.save')}
          </Button>
        </VStack>
      }
    >
      <ScrollView style={{ flexShrink: 1 }} keyboardShouldPersistTaps="handled">
        <VStack gap={3} className="px-5 pb-4">
          <Text tone="muted" variant="bodySm">
            {t('groups.expenses.hint')}
          </Text>
          <Input label={t('groups.expenses.concept')} value={concept} onChangeText={setConcept} maxLength={200} testID="expense-concept" />
          <Input
            label={t('groups.cuota.payment.amount')}
            value={amount}
            onChangeText={setAmount}
            keyboardType="decimal-pad"
            error={error}
            testID="expense-amount"
          />
          <DateField
            label={t('groups.cuota.payment.date')}
            value={pickedDateOfDayKey(on)}
            onChange={(d) => setOn(d ? dayKeyOfPickedDate(d) : todayKey())}
            maximumDate={new Date()}
            testID="expense-date"
          />
          <HStack gap={3} align="center">
            <ImagePickerField
              uri={receipt?.previewUri ?? null}
              onPress={() => {
                pickImageAsBlob()
                  .then((picked) => {
                    if (picked) setReceipt(picked);
                  })
                  .catch(() => showAlert(t('groups.records.error')));
              }}
              label={t('groups.expenses.receipt')}
              size={72}
              testID="expense-receipt"
            />
            <Text variant="bodySm" className="flex-1">
              {t(receipt ? 'groups.cuota.report.receiptAdded' : 'groups.expenses.receipt')}
            </Text>
          </HStack>
        </VStack>
      </ScrollView>
    </BottomSheet>
  );
}

/** A member's own gastos adelantados on Cuentas: the button to send one and where each stands. */
export function MyExpenseClaims({ orgId, uid }: { orgId: string; uid: string }) {
  const { t } = useT();
  const [open, setOpen] = useState(false);
  const mine = useWatch<ExpenseClaim[]>('groups:watchMyExpenseClaims', `${orgId}|${uid}`, (next, error) =>
    watchMyExpenseClaims(orgId, uid, next, error),
  );
  const claims = [...(mine.data ?? [])].sort(newestFirst);

  return (
    <VStack gap={2} testID="my-expenses">
      <Button variant="secondary" fullWidth testID="expense-open" onPress={() => setOpen(true)}>
        {t('groups.expenses.open')}
      </Button>
      {claims.length > 0 ? (
        <VStack gap={1}>
          <Text className="font-bold">{t('groups.expenses.mine')}</Text>
          {claims.map((c) => (
            <HStack key={c.id} gap={2} justify="between" align="center" className="py-1" testID={`my-expense-${c.id}`}>
              <VStack className="flex-1">
                <Text variant="bodySm">{`${c.concept} · ${centsLabel(c.amountCents)}`}</Text>
                <Text variant="caption" tone={STATUS_TONE[c.status]}>
                  {`${formatDayKey(c.on)} · ${t(`groups.expenses.status.${c.status}`)}`}
                </Text>
              </VStack>
            </HStack>
          ))}
        </VStack>
      ) : null}
      <ExpenseClaimSheet
        visible={open}
        onSave={async ({ receipt, ...values }) => {
          await submitExpenseClaim(orgId, values, uid, receipt);
        }}
        onClose={() => setOpen(false)}
      />
    </VStack>
  );
}

/**
 * The junta's gastos adelantados on its Cuentas: the pending ones to approve
 * (which books the expense) or turn down, and what is still owed to whom until
 * marked repaid. Hidden while there is nothing to act on.
 */
export function ExpenseClaimsAdmin({ orgId, uid }: { orgId: string; uid: string }) {
  const { t } = useT();
  const claims = useWatch<ExpenseClaim[]>('groups:watchExpenseClaims', orgId, (next, error) => watchExpenseClaims(orgId, next, error));
  const socios = useWatch<Socio[]>('groups:watchOrgSocios', orgId, (next, error) => watchOrgSocios(orgId, next, error));
  const pending = useMemo(() => (claims.data ?? []).filter((c) => c.status === 'pending').sort(newestFirst), [claims.data]);
  const owed = useMemo(() => owedByClaimant(claims.data ?? []), [claims.data]);
  if (pending.length === 0 && owed.length === 0) return null;

  const nameOf = (memberUid: string) =>
    (socios.data ?? []).find((s) => s.kind === 'member' && s.uid === memberUid)?.displayName ?? '—';
  const fail = () => showAlert(t('groups.records.error'));

  return (
    <VStack gap={2} className="rounded-lg bg-surface-elevated border border-subtle p-3" testID="expenses-admin">
      <Text className="font-bold">{t('groups.expenses.admin.title')}</Text>
      {pending.map((c) => (
        <VStack key={c.id} gap={1} className="border-t border-subtle pt-2" testID={`expense-pending-${c.id}`}>
          <Text variant="bodySm">{`${nameOf(c.claimantUid)} · ${c.concept} · ${centsLabel(c.amountCents)} · ${formatDayKey(c.on)}`}</Text>
          <HStack gap={3} align="center">
            <Button
              testID={`expense-approve-${c.id}`}
              onPress={() => {
                approveExpenseClaim(orgId, c, nameOf(c.claimantUid), uid).catch(fail);
              }}
            >
              {t('groups.expenses.admin.approve')}
            </Button>
            <Pressable
              testID={`expense-reject-${c.id}`}
              accessibilityRole="button"
              hitSlop={8}
              onPress={() => {
                rejectExpenseClaim(orgId, c.id, uid).catch(fail);
              }}
            >
              <Text variant="bodySm" tone="danger" className="font-medium">
                {t('groups.expenses.admin.reject')}
              </Text>
            </Pressable>
            {c.hasReceipt ? <ReceiptLink orgId={orgId} paymentId={c.id} /> : null}
          </HStack>
        </VStack>
      ))}
      {owed.map((o) =>
        o.claims.map((c) => (
          <HStack key={c.id} gap={2} justify="between" align="center" className="border-t border-subtle pt-2" testID={`expense-owed-${c.id}`}>
            <Text variant="bodySm" className="flex-1">
              {`${t('groups.expenses.admin.owed', { name: nameOf(o.claimantUid), amount: centsLabel(c.amountCents) })} · ${c.concept}`}
            </Text>
            <Pressable
              testID={`expense-repaid-${c.id}`}
              accessibilityRole="button"
              hitSlop={8}
              onPress={() =>
                showConfirm(
                  t('groups.expenses.admin.repaid'),
                  t('groups.expenses.admin.owed', { name: nameOf(o.claimantUid), amount: centsLabel(c.amountCents) }),
                  () => {
                    markExpenseClaimRepaid(orgId, c.id, uid).catch(fail);
                  },
                  { confirmText: t('groups.expenses.admin.repaid'), cancelText: t('common.cancel') },
                )
              }
            >
              <Text variant="bodySm" tone="accent" className="font-medium">
                {t('groups.expenses.admin.repaid')}
              </Text>
            </Pressable>
          </HStack>
        )),
      )}
    </VStack>
  );
}
