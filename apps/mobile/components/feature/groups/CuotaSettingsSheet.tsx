import { useEffect, useState } from 'react';
import { ScrollView } from 'react-native';
import {
  cuotaAgeBandInvalid,
  currentPeriodKey,
  MAX_CUOTA_AGE,
  MAX_CUOTA_TIERS,
  parseEuroCents,
  type CuotaPeriodicity,
  type CuotaSettingsInput,
  type CuotaTierInput,
} from '@cultuvilla/shared/models/organization';
import type { CuotaSettings } from '@cultuvilla/shared/services/cuotaService';
import { monthLongLabels } from '@cultuvilla/shared/utils';
import { Button, HStack, Input, Pressable, Text, Toggle, VStack } from '../../primitives';
import { SegmentedToggle } from '../SegmentedToggle';
import { FormModal } from '../../layout/FormModal';
import { useT } from '../../../lib/i18n';
import { showAlert } from '../../../lib/dialogs';
import { centsInputValue } from '../../../lib/orgs/cuota';
import { SelectField } from './SelectField';
import { CuotaYearAmountsField, parseYearDrafts, yearDraftsOf, type YearDraft } from './CuotaYearAmountsField';

export type CuotaSettingsValues = Omit<CuotaSettingsInput, 'configuredBy' | 'updatedAt'>;

interface TierDraft {
  id: string;
  name: string;
  amount: string;
  years: YearDraft[];
  coversPersonas: boolean;
  ageFrom: string;
  ageUntil: string;
}

interface Draft {
  amount: string;
  years: YearDraft[];
  periodicity: CuotaPeriodicity;
  dueMonth: number;
  dueDay: string;
  bizum: string;
  iban: string;
  payInstructions: string;
  tiers: TierDraft[];
}

function draftOf(settings: CuotaSettings | null): Draft {
  return {
    amount: settings ? centsInputValue(settings.amountCents) : '',
    years: yearDraftsOf(settings?.yearAmounts ?? []),
    periodicity: settings?.periodicity ?? 'yearly',
    dueMonth: settings?.dueMonth ?? 1,
    dueDay: String(settings?.dueDay ?? 1),
    bizum: settings?.bizum ?? '',
    iban: settings?.iban ?? '',
    payInstructions: settings?.payInstructions ?? '',
    tiers: (settings?.tiers ?? []).map((tier) => ({
      ...tier,
      amount: centsInputValue(tier.amountCents),
      years: yearDraftsOf(tier.yearAmounts),
      ageFrom: typeof tier.ageFrom === 'number' ? String(tier.ageFrom) : '',
      ageUntil: typeof tier.ageUntil === 'number' ? String(tier.ageUntil) : '',
    })),
  };
}

const DAYS = Array.from({ length: 31 }, (_, i) => String(i + 1));

function newTierId(): string {
  return `t${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}

function intIn(text: string, min: number, max: number): number | null {
  if (!/^\d{1,3}$/.test(text.trim())) return null;
  const n = Number(text.trim());
  return n >= min && n <= max ? n : null;
}

/** Blank → no bound; undefined for anything that is not an age. */
function optionalAge(text: string): number | null | undefined {
  if (text.trim() === '') return null;
  return intIn(text, 0, MAX_CUOTA_AGE) ?? undefined;
}

type Errors = Partial<Record<'amount' | 'years' | 'dueDay' | `tier-${string}` | `tierYears-${string}` | `tierAge-${string}`, string>>;

/**
 * Configure the cuota: amount, period, due date, how to pay and tiers. A first
 * configuration starts tracking at the current period with the reminders off:
 * they are switched on in the group's Ajustes, once the treasurer has recorded
 * the payments already collected on paper.
 */
export function CuotaSettingsSheet({
  visible,
  settings,
  onSave,
  onClose,
}: {
  visible: boolean;
  settings: CuotaSettings | null;
  onSave: (values: CuotaSettingsValues) => Promise<void>;
  onClose: () => void;
}) {
  const { t } = useT();
  const [draft, setDraft] = useState<Draft>(() => draftOf(settings));
  const [errors, setErrors] = useState<Errors>({});
  const [saving, setSaving] = useState(false);

  // Reset on open only, like TypedSocioSheet: a snapshot mid-edit must not wipe the form.
  useEffect(() => {
    if (visible) {
      setDraft(draftOf(settings));
      setErrors({});
    }
  }, [visible]);

  const set = <K extends keyof Draft>(key: K, value: Draft[K]) => setDraft((d) => ({ ...d, [key]: value }));
  const setTier = (id: string, patch: Partial<TierDraft>) =>
    setDraft((d) => ({ ...d, tiers: d.tiers.map((tier) => (tier.id === id ? { ...tier, ...patch } : tier)) }));

  const save = () => {
    const next: Errors = {};
    const amountCents = parseEuroCents(draft.amount);
    if (amountCents === null) next.amount = t('groups.cuota.settings.amountInvalid');
    const yearAmounts = parseYearDrafts(draft.years);
    if (yearAmounts === null) next.years = t('groups.cuota.settings.yearsInvalid');
    const dueDay = intIn(draft.dueDay, 1, 31);
    if (dueDay === null) next.dueDay = t('groups.cuota.settings.dueDayInvalid');
    const tiers: CuotaTierInput[] = [];
    for (const tier of draft.tiers) {
      const cents = parseEuroCents(tier.amount);
      const tierYears = parseYearDrafts(tier.years);
      if (tierYears === null) next[`tierYears-${tier.id}`] = t('groups.cuota.settings.yearsInvalid');
      const ageFrom = optionalAge(tier.ageFrom);
      const ageUntil = optionalAge(tier.ageUntil);
      const ageOk = ageFrom !== undefined && ageUntil !== undefined && !cuotaAgeBandInvalid(ageFrom, ageUntil);
      if (!ageOk) next[`tierAge-${tier.id}`] = t('groups.cuota.settings.ageInvalid');
      if (!tier.name.trim()) next[`tier-${tier.id}`] = t('groups.cuota.settings.tierNameRequired');
      else if (cents === null) next[`tier-${tier.id}`] = t('groups.cuota.settings.amountInvalid');
      else if (tierYears && ageOk) {
        tiers.push({
          id: tier.id,
          name: tier.name.trim(),
          amountCents: cents,
          yearAmounts: tierYears,
          coversPersonas: tier.coversPersonas,
          ageFrom,
          ageUntil,
        });
      }
    }
    setErrors(next);
    if (amountCents === null || yearAmounts === null || dueDay === null || Object.keys(next).length > 0) return;

    // A changed period restarts tracking now: a yearly '2026' and a monthly
    // '2026-10' are different calendars.
    const keepStart = settings && settings.periodicity === draft.periodicity;
    setSaving(true);
    onSave({
      amountCents,
      yearAmounts,
      periodicity: draft.periodicity,
      dueMonth: draft.dueMonth,
      dueDay,
      graceDays: 0,
      startPeriod: keepStart ? settings.startPeriod : currentPeriodKey(draft.periodicity),
      tiers,
      bizum: draft.bizum,
      iban: draft.iban,
      payInstructions: draft.payInstructions,
      remindersEnabled: settings?.remindersEnabled ?? false,
    })
      .then(onClose)
      .catch(() => showAlert(t('groups.cuota.error')))
      .finally(() => setSaving(false));
  };

  const months = monthLongLabels();

  return (
    <FormModal
      visible={visible}
      onClose={onClose}
      title={t('groups.cuota.settings.title')}
      testID="cuota-settings-sheet"
      footer={
        <VStack className="px-5 pt-3">
          <Button onPress={save} loading={saving} fullWidth testID="cuota-settings-save">
            {t('groups.cuota.settings.save')}
          </Button>
        </VStack>
      }
    >
      <ScrollView style={{ flex: 1 }} keyboardShouldPersistTaps="handled" testID="cuota-settings-scroll">
        <VStack gap={3} className="px-4 pt-4 pb-6">
          <Input
            label={t('groups.cuota.settings.amount')}
            value={draft.amount}
            onChangeText={(v) => set('amount', v)}
            keyboardType="decimal-pad"
            error={errors.amount}
            testID="cuota-settings-amount"
          />
          <CuotaYearAmountsField
            testID="cuota-settings-years"
            rows={draft.years}
            error={errors.years}
            onChange={(years) => set('years', years)}
          />
          <Text variant="bodySm" className="font-bold">
            {t('groups.cuota.settings.periodicity')}
          </Text>
          <SegmentedToggle
            testID="cuota-settings-periodicity"
            value={draft.periodicity}
            options={(['yearly', 'monthly'] as const).map((p) => ({ value: p, label: t(`groups.cuota.periodicity.${p}`) }))}
            onChange={(p) => set('periodicity', p)}
          />
          {draft.periodicity === 'yearly' ? (
            <SelectField
              label={t('groups.cuota.settings.dueMonth')}
              testID="cuota-settings-month"
              value={String(draft.dueMonth)}
              options={months.map((label, i) => ({ value: String(i + 1), label }))}
              onChange={(m) => set('dueMonth', Number(m))}
            />
          ) : null}
          <SelectField
            label={t('groups.cuota.settings.dueDay')}
            testID="cuota-settings-day"
            value={draft.dueDay}
            options={DAYS.map((d) => ({ value: d, label: d }))}
            onChange={(v) => set('dueDay', v)}
          />
          <Input
            label={t('groups.cuota.settings.bizum')}
            value={draft.bizum}
            onChangeText={(v) => set('bizum', v)}
            keyboardType="phone-pad"
            testID="cuota-settings-bizum"
          />
          <Input
            label={t('groups.cuota.settings.iban')}
            value={draft.iban}
            onChangeText={(v) => set('iban', v)}
            autoCapitalize="characters"
            testID="cuota-settings-iban"
          />
          <Input
            label={t('groups.cuota.settings.payInstructions')}
            value={draft.payInstructions}
            onChangeText={(v) => set('payInstructions', v)}
            multiline
            testID="cuota-settings-instructions"
          />

          <Text variant="bodySm" className="font-bold pt-2">
            {t('groups.cuota.settings.tiers')}
          </Text>
          <Text variant="bodySm" tone="muted">
            {t('groups.cuota.settings.tiersHint')}
          </Text>
          {draft.tiers.map((tier) => (
            <VStack key={tier.id} gap={2} className="py-2 border-b border-subtle" testID={`cuota-tier-${tier.id}`}>
              <Input
                label={t('groups.cuota.settings.tierName')}
                value={tier.name}
                onChangeText={(name) => setTier(tier.id, { name })}
                error={errors[`tier-${tier.id}`]}
                testID={`cuota-tier-name-${tier.id}`}
              />
              <Input
                label={t('groups.cuota.settings.amount')}
                value={tier.amount}
                onChangeText={(amount) => setTier(tier.id, { amount })}
                keyboardType="decimal-pad"
                testID={`cuota-tier-amount-${tier.id}`}
              />
              <CuotaYearAmountsField
                testID={`cuota-tier-years-${tier.id}`}
                rows={tier.years}
                error={errors[`tierYears-${tier.id}`]}
                onChange={(years) => setTier(tier.id, { years })}
              />
              <HStack gap={2}>
                <Input
                  label={t('groups.cuota.settings.ageFrom')}
                  value={tier.ageFrom}
                  onChangeText={(ageFrom) => setTier(tier.id, { ageFrom })}
                  keyboardType="number-pad"
                  className="flex-1"
                  testID={`cuota-tier-age-from-${tier.id}`}
                />
                <Input
                  label={t('groups.cuota.settings.ageUntil')}
                  value={tier.ageUntil}
                  onChangeText={(ageUntil) => setTier(tier.id, { ageUntil })}
                  keyboardType="number-pad"
                  className="flex-1"
                  testID={`cuota-tier-age-until-${tier.id}`}
                />
              </HStack>
              <Text variant="caption" tone={errors[`tierAge-${tier.id}`] ? 'danger' : 'muted'}>
                {errors[`tierAge-${tier.id}`] ?? t('groups.cuota.settings.ageHint')}
              </Text>
              <Toggle
                testID={`cuota-tier-covers-${tier.id}`}
                value={tier.coversPersonas}
                label={t('groups.cuota.settings.tierCovers')}
                onValueChange={(coversPersonas) => setTier(tier.id, { coversPersonas })}
              />
              <Pressable
                testID={`cuota-tier-remove-${tier.id}`}
                accessibilityRole="button"
                onPress={() => setDraft((d) => ({ ...d, tiers: d.tiers.filter((x) => x.id !== tier.id) }))}
              >
                <Text variant="bodySm" className="text-accent">
                  {t('groups.cuota.settings.removeTier')}
                </Text>
              </Pressable>
            </VStack>
          ))}
          {draft.tiers.length < MAX_CUOTA_TIERS ? (
            <HStack>
              <Button
                variant="secondary"
                testID="cuota-tier-add"
                onPress={() =>
                  setDraft((d) => ({ ...d, tiers: [...d.tiers, { id: newTierId(), name: '', amount: '', years: [], coversPersonas: false, ageFrom: '', ageUntil: '' }] }))
                }
              >
                {t('groups.cuota.settings.addTier')}
              </Button>
            </HStack>
          ) : null}
        </VStack>
      </ScrollView>
    </FormModal>
  );
}
