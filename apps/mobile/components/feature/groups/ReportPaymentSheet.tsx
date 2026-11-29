import { useEffect, useState } from 'react';
import { ScrollView } from 'react-native';
import { parseEuroCents, type CuotaPaymentMethod } from '@cultuvilla/shared/models/organization';
import type { UploadableImage } from '@cultuvilla/shared/services/imageService';
import { BottomSheet, Button, DateField, HStack, ImagePickerField, Input, Pressable, Text, VStack } from '../../primitives';
import { SelectField } from './SelectField';
import { useT } from '../../../lib/i18n';
import { showAlert } from '../../../lib/dialogs';
import { pickImageAsBlob } from '../../../lib/images';
import { centsInputValue, dayKeyOfPickedDate, pickedDateOfDayKey, todayKey } from '../../../lib/orgs/cuota';

/** How a socio pays off-app on their own. Domiciliación is the bank's doing, never reported. */
const REPORT_METHODS: readonly CuotaPaymentMethod[] = ['bizum', 'transferencia', 'efectivo'];

export interface ReportRow {
  socioId: string;
  name: string;
  /** What this row still owes this period — the amount the form starts with. */
  leftCents: number;
}

export interface ReportValues {
  socioId: string;
  amountCents: number;
  method: CuotaPaymentMethod;
  paidOn: string;
  note: string;
  receipt: UploadableImage | null;
}

/**
 * "He pagado": a member tells the junta they paid, for their own row or a
 * persona they answer for. It counts at once; the junta checks it later. A
 * receipt photo is optional and only the junta and the member see it.
 */
export function ReportPaymentSheet({
  visible,
  rows,
  onSave,
  onClose,
}: {
  visible: boolean;
  /** The rows that still owe, own row first. */
  rows: readonly ReportRow[];
  onSave: (values: ReportValues) => Promise<void>;
  onClose: () => void;
}) {
  const { t } = useT();
  const [socioId, setSocioId] = useState('');
  const [amount, setAmount] = useState('');
  const [method, setMethod] = useState<CuotaPaymentMethod>('bizum');
  const [paidOn, setPaidOn] = useState(todayKey());
  const [note, setNote] = useState('');
  const [receipt, setReceipt] = useState<UploadableImage | null>(null);
  const [error, setError] = useState<string | undefined>();
  const [saving, setSaving] = useState(false);

  const pickRow = (id: string) => {
    setSocioId(id);
    const left = rows.find((r) => r.socioId === id)?.leftCents ?? 0;
    setAmount(left > 0 ? centsInputValue(left) : '');
  };

  useEffect(() => {
    if (visible) {
      pickRow(rows[0]?.socioId ?? '');
      setMethod('bizum');
      setPaidOn(todayKey());
      setNote('');
      setReceipt(null);
      setError(undefined);
    }
    // Reset only when the sheet opens, not on every snapshot of the rows.
  }, [visible]);

  const pickReceipt = () => {
    pickImageAsBlob()
      .then((picked) => {
        if (picked) setReceipt(picked);
      })
      .catch(() => showAlert(t('groups.cuota.error')));
  };

  const save = () => {
    const cents = parseEuroCents(amount);
    if (cents === null || cents === 0) {
      setError(t('groups.cuota.settings.amountInvalid'));
      return;
    }
    if (!socioId) return;
    setSaving(true);
    onSave({ socioId, amountCents: cents, method, paidOn, note, receipt })
      .then(onClose)
      .catch(() => showAlert(t('groups.cuota.error')))
      .finally(() => setSaving(false));
  };

  return (
    <BottomSheet
      visible={visible}
      onClose={onClose}
      title={t('groups.cuota.report.title')}
      closeLabel={t('common.close')}
      testID="cuota-report-sheet"
      footer={
        <VStack className="px-5 pt-3">
          <Button onPress={save} loading={saving} fullWidth testID="cuota-report-save">
            {t('groups.cuota.report.save')}
          </Button>
        </VStack>
      }
    >
      <ScrollView style={{ flexShrink: 1 }} keyboardShouldPersistTaps="handled" testID="cuota-report-scroll">
        <VStack gap={3} className="px-5 pb-4">
          <Text tone="muted" variant="bodySm">
            {t('groups.cuota.report.hint')}
          </Text>
          {rows.length > 1 ? (
            <SelectField
              label={t('groups.cuota.report.forWhom')}
              testID="cuota-report-socio"
              value={socioId}
              options={rows.map((r) => ({ value: r.socioId, label: r.name }))}
              onChange={pickRow}
            />
          ) : null}
          <Input
            label={t('groups.cuota.payment.amount')}
            value={amount}
            onChangeText={setAmount}
            keyboardType="decimal-pad"
            error={error}
            testID="cuota-report-amount"
          />
          <SelectField
            label={t('groups.cuota.payment.method')}
            testID="cuota-report-method"
            value={method}
            options={REPORT_METHODS.map((m) => ({ value: m, label: t(`groups.cuota.methods.${m}`) }))}
            onChange={setMethod}
          />
          <DateField
            label={t('groups.cuota.payment.date')}
            value={pickedDateOfDayKey(paidOn)}
            onChange={(d) => setPaidOn(d ? dayKeyOfPickedDate(d) : todayKey())}
            maximumDate={new Date()}
            testID="cuota-report-date"
          />
          <Input label={t('groups.cuota.payment.note')} value={note} onChangeText={setNote} testID="cuota-report-note" />
          <HStack gap={3} align="center">
            <ImagePickerField
              uri={receipt?.previewUri ?? null}
              onPress={pickReceipt}
              label={t('groups.cuota.report.receipt')}
              size={72}
              testID="cuota-report-receipt"
            />
            <VStack gap={1} className="flex-1">
              <Text variant="bodySm">{t(receipt ? 'groups.cuota.report.receiptAdded' : 'groups.cuota.report.receipt')}</Text>
              {receipt ? (
                <Pressable testID="cuota-report-receipt-remove" accessibilityRole="button" hitSlop={8} onPress={() => setReceipt(null)}>
                  <Text variant="bodySm" tone="danger" className="font-medium">
                    {t('groups.cuota.report.receiptRemove')}
                  </Text>
                </Pressable>
              ) : null}
            </VStack>
          </HStack>
        </VStack>
      </ScrollView>
    </BottomSheet>
  );
}
